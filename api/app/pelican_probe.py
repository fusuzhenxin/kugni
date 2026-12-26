"""A reproducible visual probe. Rendering is isolated; visual quality is not scored."""
import re
import secrets
import time
import xml.etree.ElementTree as ET

from .probe_protocols import request_probe
from .probe_limits import DEFAULT_TIMEOUT, ProbeCancelled, failure_details
from .test_content import current_snapshot, render_prompt, output_budget

SVG_NS = 'http://www.w3.org/2000/svg'
ET.register_namespace('', SVG_NS)
ANIMATION = {'animate', 'animateTransform', 'animateMotion', 'set', 'mpath'}
ELEMENTS = {'svg', 'g', 'defs', 'symbol', 'title', 'desc', 'style', 'path', 'rect', 'circle', 'ellipse',
            'line', 'polyline', 'polygon', 'text', 'tspan', 'textPath', 'use', 'clipPath', 'mask',
            'linearGradient', 'radialGradient', 'stop', 'pattern', 'marker', *ANIMATION}


def local_name(value):
    return value.rsplit('}', 1)[-1]


def clean_css(value):
    # CSS runs only in an opaque-origin, scriptless frame with default-src none.
    # Reject remote loads even before applying the frame's CSP.
    if re.search(r'@(?:import|font-face)|url\s*\((?!\s*[\'"]?#)|expression\s*\(|[<>]', value, re.I):
        return ''
    return value[:60000]


def sanitize_svg(source, animated=True):
    if not isinstance(source, str) or len(source) > 120000:
        raise ValueError('SVG 内容超出大小限制')
    match = re.search(r'<svg\b[\s\S]*?</svg\s*>', source, re.I)
    if not match or re.search(r'<!DOCTYPE|<!ENTITY', source, re.I):
        raise ValueError('模型未返回完整、安全的 SVG')
    try:
        root = ET.fromstring(match[0])
    except ET.ParseError as exc:
        raise ValueError('SVG 格式无效') from exc
    if local_name(root.tag) != 'svg' or len(list(root.iter())) > 3000:
        raise ValueError('SVG 结构超出限制')
    for parent in list(root.iter()):
        for child in list(parent):
            if local_name(child.tag) not in ELEMENTS or not animated and local_name(child.tag) in ANIMATION:
                parent.remove(child)
        for key, value in list(parent.attrib.items()):
            name = local_name(key).lower()
            if name.startswith('on') or name in ['src', 'srcdoc'] or name == 'href' and not re.fullmatch(r'#[a-zA-Z_][\w:.-]*', value):
                del parent.attrib[key]
            elif name == 'style':
                parent.attrib[key] = clean_css(value)
            elif re.search(r'url\s*\((?!\s*[\'"]?#)|(?:https?|javascript|data):', value, re.I):
                del parent.attrib[key]
        if local_name(parent.tag) == 'style':
            parent.text = clean_css(parent.text or '')
    # Namespace-less SVG returned by some models must still render in HTML.
    for element in root.iter():
        element.tag = '{' + SVG_NS + '}' + local_name(element.tag)
    root.set('width', '100%')
    root.set('height', '100%')
    if 'viewBox' not in root.attrib:
        root.set('viewBox', '0 0 800 600')
    value = ET.tostring(root, encoding='unicode')
    if not animated:
        value = value.replace('</svg>', '<style>*{animation:none!important;transition:none!important}</style></svg>')
    return value


def artwork_document(source, animated=True):
    svg = sanitize_svg(source, animated)
    return '<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:#fff}svg{display:block;width:100%;height:100%}</style><body>' + svg + '</body></html>'


def run_pelican(base, secret, protocol, model, timeout=DEFAULT_TIMEOUT, progress=None, cancelled=None, retries=0, test_config=None):
    from .testing import safe_error
    if cancelled and cancelled():
        return None, {'version': 'kugni-pelican-v1', 'testType': '鹈鹕测试', 'success': False, 'complete': False, 'cancelled': True}
    code = secrets.token_hex(3).upper()
    started, requests, attempts = time.perf_counter(), 0, []
    config = current_snapshot('鹈鹕测试', test_config)
    prompt = render_prompt(config['template']['promptTemplate'], {'verification_code': code})
    configuration = {k: config[k] for k in ['version', 'templateId', 'templateVersion']}
    if progress:
        progress({'kind': '鹈鹕测试', 'completed': 0, 'total': 1, 'title': '正在生成本轮动画画面'})
    try:
        import httpx
        for attempt in range(retries + 1):
            if cancelled and cancelled(): raise ProbeCancelled('检测已取消')
            requests += 1
            if progress: progress({'kind': '鹈鹕测试', 'completed': 0, 'total': 1, 'attempt': requests, 'title': '正在生成本轮动画画面'})
            try:
                reply = request_probe(base, secret, protocol, model, {'prompt': prompt, 'max_tokens': output_budget(config)}, timeout,
                                      stream=True, progress=progress, cancelled=cancelled, text_limit=120000)
                break
            except (httpx.HTTPError, ValueError) as exc:
                attempts.append({'attempt': requests, 'error': str(exc) if isinstance(exc, ValueError) else safe_error(exc), **failure_details(exc)})
                transient = isinstance(exc, httpx.TransportError) or isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code in [502, 503, 504]
                if not transient or attempt == retries or cancelled and cancelled(): raise
        svg = sanitize_svg(reply['text'])
        root = ET.fromstring(svg)
        # These are structural observations, not a claim that animation looks good.
        animated = any(local_name(node.tag) in ANIMATION for node in root.iter()) or bool(re.search(r'@keyframes|animation\s*:', svg))
        code_present = code in ''.join(root.itertext())
        evidence = {'version': 'kugni-pelican-v1', 'testType': '鹈鹕测试', 'protocol': protocol,
                    'requestedModel': model, 'success': True, 'complete': True, 'svg': svg,
                    'animationDetected': animated, 'verificationCode': code, 'codePresent': code_present,
                    'elapsedMs': round((time.perf_counter() - started) * 1000), 'requestCount': requests, 'usage': reply.get('usage', {}),
                    'streamed': reply.get('streamed', False), 'ttftMs': reply.get('ttftMs'), 'textChunks': reply.get('textChunks'),
                    'timeoutSeconds': timeout, 'attempts': attempts,
                    'configuration': configuration, 'requestPrompt': prompt, 'referenceNotes': config['template'].get('referenceNotes', ''),
                    'outputTokenLimit': output_budget(config), 'appliedOutputTokenLimit': reply.get('outputTokenLimit'), 'outputLimitSource': reply.get('outputLimitSource'),
                    'reportedModel': reply.get('reportedModel', ''), 'scored': False,
                    'conclusion': '仅记录 SVG 动画声明与校验码；画面和动作由读者查看，不参与综合评分。'}
    except Exception as exc:
        import httpx
        from fastapi import HTTPException
        if not isinstance(exc, (httpx.HTTPError, HTTPException, ValueError, KeyError, TypeError)):
            raise
        evidence = {'version': 'kugni-pelican-v1', 'testType': '鹈鹕测试', 'protocol': protocol,
                    'requestedModel': model, 'success': False, 'complete': False, 'requestCount': requests,
                    'elapsedMs': round((time.perf_counter() - started) * 1000), 'timeoutSeconds': timeout,
                    'cancelled': isinstance(exc, ProbeCancelled), 'attempts': attempts, **failure_details(exc),
                    'outputTokenLimit': output_budget(config),
                    'configuration': configuration, 'requestPrompt': prompt, 'referenceNotes': config['template'].get('referenceNotes', ''),
                    'error': str(exc) if isinstance(exc, ValueError) else safe_error(exc), 'scored': False}
    if progress:
        progress({'kind': '鹈鹕测试', 'completed': 1, 'total': 1})
    return None, evidence
