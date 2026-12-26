"""Protocol-specific probe payloads and normalized, unguessed response fields."""
import base64
import json
import time
from .probe_limits import DEFAULT_TIMEOUT


def image_part(part, protocol):
    if part.get('type') != 'image_url': return {'type': 'text', 'text': part.get('text', '')}
    url = part['image_url']['url']
    if protocol == 'OpenAI Responses': return {'type': 'input_image', 'image_url': url}
    metadata, encoded = url.split(',', 1)
    mime = metadata.split(':', 1)[1].split(';', 1)[0]
    if protocol == 'Google Gemini': return {'inlineData': {'mimeType': mime, 'data': encoded}}
    return {'type': 'image', 'source': {'type': 'base64', 'media_type': mime, 'data': encoded}}


def build_request(base, secret, protocol, model, spec):
    from .testing import endpoint
    messages = spec.get('messages') or [{'role': 'user', 'content': spec.get('prompt', '只回复 OK。')}]
    budget = spec.get('max_tokens', 256)
    headers = {'Authorization': 'Bearer ' + secret}
    body = {'model': model}
    system = '\n'.join(message['content'] for message in messages if message['role'] == 'system')
    if protocol == 'OpenAI Chat Completions':
        url = endpoint(base, '/chat/completions')
        body.update(messages=messages)
        if budget not in [None, 0]: body['max_completion_tokens' if any(tag in model.lower() for tag in ['gpt-5', 'gpt-6', 'o1', 'o3', 'o4']) else 'max_tokens'] = budget
        for field in ['stop', 'tools', 'tool_choice', 'reasoning_effort', 'temperature']:
            if field in spec: body[field] = spec[field]
    elif protocol == 'OpenAI Responses':
        url = endpoint(base, '/responses')
        inputs = []
        for message in messages:
            if message['role'] == 'system': continue
            content = message['content']
            if isinstance(content, list):
                content = [image_part(part, protocol) if part.get('type') == 'image_url' else {'type': 'input_text', 'text': part.get('text', '')} for part in content]
            inputs.append({'role': message['role'], 'content': content})
        body.update(input=inputs)
        if budget not in [None, 0]: body['max_output_tokens'] = budget
        if system: body['instructions'] = system
        if 'tools' in spec:
            body['tools'] = [{'type': 'function', **item['function']} for item in spec['tools']]
            choice = spec.get('tool_choice', {})
            body['tool_choice'] = {'type': 'function', 'name': choice['function']['name']} if isinstance(choice, dict) else choice
        if 'reasoning_effort' in spec: body['reasoning'] = {'effort': spec['reasoning_effort']}
        if 'temperature' in spec: body['temperature'] = spec['temperature']
        # Responses has no stop parameter; the suite explicitly skips that probe.
    elif protocol == 'Anthropic Messages':
        url = endpoint(base, '/messages')
        headers = {'x-api-key': secret, 'anthropic-version': '2023-06-01'}
        body.update(messages=[{'role': message['role'], 'content': [image_part(part, protocol) for part in message['content']] if isinstance(message['content'], list) else message['content']} for message in messages if message['role'] != 'system'])
        if budget not in [None, 0]: body['max_tokens'] = budget
        if system: body['system'] = system
        if 'stop' in spec: body['stop_sequences'] = spec['stop']
        if 'tools' in spec:
            body['tools'] = [{'name': item['function']['name'], 'description': item['function'].get('description', ''), 'input_schema': item['function']['parameters']} for item in spec['tools']]
            body['tool_choice'] = {'type': 'tool', 'name': spec['tool_choice']['function']['name']}
        if 'temperature' in spec: body['temperature'] = spec['temperature']
    elif protocol == 'Google Gemini':
        url = endpoint(base, '/models/' + model + ':generateContent', 'gemini')
        headers = {'x-goog-api-key': secret}
        body = {'contents': [{'role': 'model' if message['role'] == 'assistant' else 'user', 'parts': [image_part(part, protocol) if part.get('type') == 'image_url' else {'text': part.get('text', '')} for part in message['content']] if isinstance(message['content'], list) else [{'text': message['content']}]} for message in messages if message['role'] != 'system'], 'generationConfig': {}}
        if budget not in [None, 0]: body['generationConfig']['maxOutputTokens'] = budget
        if system: body['systemInstruction'] = {'parts': [{'text': system}]}
        if 'stop' in spec: body['generationConfig']['stopSequences'] = spec['stop']
        if 'tools' in spec:
            body['tools'] = [{'functionDeclarations': [item['function'] for item in spec['tools']]}]
            body['toolConfig'] = {'functionCallingConfig': {'mode': 'ANY', 'allowedFunctionNames': [spec['tool_choice']['function']['name']]}}
    else: raise ValueError('unsupported protocol')
    return url, headers, body


def normalize_reply(data, protocol, text_limit=60000):
    text, tools, finish = '', [], ''
    if not isinstance(data, dict) or data.get('error'): raise ValueError('invalid response')
    if protocol == 'OpenAI Chat Completions':
        choices = data.get('choices') or []
        message = choices[0].get('message', {}) if choices else {}
        text = message.get('content') or ''
        if isinstance(text, list): text = ''.join(part.get('text', '') for part in text if part.get('type') == 'text')
        tools = [item.get('function', {}) for item in message.get('tool_calls', [])]
        finish = choices[0].get('finish_reason') if choices else ''
    elif protocol == 'OpenAI Responses':
        text = data.get('output_text') or ''.join(part.get('text', '') for message in data.get('output', []) if message.get('type') == 'message' or 'content' in message for part in message.get('content', []) if part.get('type') == 'output_text')
        tools = [{'name': item.get('name'), 'arguments': item.get('arguments')} for item in data.get('output', []) if item.get('type') == 'function_call']
        finish = data.get('status') or ''
    elif protocol == 'Anthropic Messages':
        text = ''.join(item.get('text', '') for item in data.get('content', []) if item.get('type') == 'text')
        tools = [{'name': item.get('name'), 'arguments': item.get('input')} for item in data.get('content', []) if item.get('type') == 'tool_use']
        finish = data.get('stop_reason') or ''
    else:
        candidates = data.get('candidates') or []
        parts = [part for candidate in candidates for part in candidate.get('content', {}).get('parts', [])]
        text = ''.join(part.get('text', '') for part in parts if not part.get('thought'))
        tools = [part['functionCall'] for part in parts if 'functionCall' in part]
        tools = [{'name': item.get('name'), 'arguments': item.get('args')} for item in tools]
        finish = candidates[0].get('finishReason') if candidates else ''
    for tool in tools:
        if isinstance(tool.get('arguments'), str):
            try: tool['arguments'] = json.loads(tool['arguments'])
            except ValueError: tool['arguments'] = None
    return {'text': str(text)[:text_limit], 'reportedModel': str(data.get('model') or data.get('modelVersion') or '')[:180],
            'responseId': str(data.get('id') or data.get('responseId') or data.get('request_id') or '')[:180],
            'finishReason': str(finish or '')[:80], 'toolCalls': tools,
            'usage': {key: value for key, value in (data.get('usage') or data.get('usageMetadata') or {}).items() if type(value) in [int, float] and value >= 0}}


def request_probe(base, secret, protocol, model, spec, timeout=DEFAULT_TIMEOUT, *, stream=False, progress=None, cancelled=None, text_limit=60000):
    if stream:
        from .streaming import stream_model
        return stream_model(base, secret, protocol, model, timeout, prompt=spec['prompt'],
                            max_tokens=spec.get('max_tokens', 256), text_limit=text_limit,
                            progress=(lambda value: progress({'stream': value})) if progress else None,
                            cancelled=cancelled)
    from .testing import request_target
    url, headers, body = build_request(base, secret, protocol, model, spec)
    started = time.perf_counter()
    raw = request_target('POST', url, headers, body, timeout)
    return {**normalize_reply(raw, protocol), 'raw': raw, 'elapsedMs': round((time.perf_counter() - started) * 1000)}
