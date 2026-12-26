"""Select request formats from the model, endpoint and advertised model metadata."""
import re
from urllib.parse import urlparse

CHAT = 'OpenAI Chat Completions'
RESPONSES = 'OpenAI Responses'
MESSAGES = 'Anthropic Messages'
GEMINI = 'Google Gemini'


def preferred_protocol(base, model):
    parsed = urlparse(base)
    path = parsed.path.rstrip('/').lower()
    if path.endswith('/responses'): return RESPONSES
    if path.endswith('/messages'): return MESSAGES
    if path.endswith('/chat/completions'): return CHAT
    if parsed.hostname == 'generativelanguage.googleapis.com' or re.search(r'/v1beta$|:generatecontent$', path): return GEMINI
    if parsed.hostname == 'api.anthropic.com': return MESSAGES
    name = model.lower()
    if 'claude' in name: return MESSAGES
    if 'gemini' in name: return GEMINI
    if 'codex' in name: return RESPONSES
    return CHAT


def advertised_protocols(row):
    values = row.get('supported_endpoint_types', row.get('supported_endpoints', row.get('supported_protocols', [])))
    if isinstance(values, dict): values = list(values)
    if isinstance(values, str): values = [values]
    aliases = {
        'openai': CHAT, 'chat': CHAT, 'chat/completions': CHAT, '/v1/chat/completions': CHAT,
        'openai-chat': CHAT, 'openai-chat-completions': CHAT, 'openai chat completions': CHAT,
        'responses': RESPONSES, 'openai-response': RESPONSES, 'openai-responses': RESPONSES,
        '/v1/responses': RESPONSES, 'openai responses': RESPONSES,
        'anthropic': MESSAGES, 'messages': MESSAGES, 'anthropic messages': MESSAGES, '/v1/messages': MESSAGES,
        'gemini': GEMINI, 'google': GEMINI, 'google gemini': GEMINI, 'generatecontent': GEMINI,
    }
    return list(dict.fromkeys(aliases[key] for value in values if isinstance(value, str)
                             for key in [value.lower().replace('_', '-')] if key in aliases)) if isinstance(values, list) else []


def model_protocol(base, model, transport, advertised=()):
    preferred = preferred_protocol(base, model)
    if advertised:
        return preferred if preferred in advertised else CHAT if CHAT in advertised else advertised[0]
    # Chat and Responses use the same authenticated model-list endpoint.
    return RESPONSES if preferred == RESPONSES and transport == CHAT else transport


def discover_auto(base, secret, model):
    from .testing import discover_with_secret
    preferred = preferred_protocol(base, model)
    candidates = list(dict.fromkeys([preferred, CHAT, MESSAGES, GEMINI]))
    errors, tried = [], set()
    for protocol in candidates:
        # Avoid sending the same GET twice for Chat/Responses.
        signature = CHAT if protocol == RESPONSES else protocol
        if signature in tried: continue
        tried.add(signature)
        rows, failures = discover_with_secret(base, secret, [protocol], timeout=10)
        if rows:
            return [{**row, 'protocol': model_protocol(base, row['id'], protocol, row.get('supportedProtocols', []))} for row in rows], []
        errors.extend(failures)
        # A remote limit, access block or transport outage is not another format.
        if any(failure.get('status') in [403, 429] or (failure.get('status') or 0) >= 500 and failure.get('status') != 501 or failure.get('transportError') for failure in failures):
            break
    return [], errors


def resolve_auto(base, secret, model):
    rows, _ = discover_auto(base, secret, model)
    matching = next((row for row in rows if row['id'] == model.removeprefix('models/')), None)
    return (matching['protocol'], 'model-list') if matching else (preferred_protocol(base, model), 'model-name')
