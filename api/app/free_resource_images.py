"""Download fixed-source catalog logos into the persistent local upload store."""
import hashlib
import io
import re
import xml.etree.ElementTree as ET
from pathlib import Path
from uuid import uuid4

import httpx
from bs4 import BeautifulSoup
from PIL import Image

from .config import settings

ORIGIN = 'https://buguoshixc.github.io/ai-deals-aggregator/'
IMAGE_PATH = re.compile(r'/uploads/(?:free-resources/)?[a-f0-9]{32,64}\.(?:webp|png|jpg|jpeg|gif|ico|svg)\Z')
SVG_TAGS = set('svg g path rect circle ellipse polygon polyline line defs linearGradient radialGradient stop clipPath mask title desc'.split())
SVG_ATTRS = set('id viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity opacity transform gradientTransform gradientUnits spreadMethod offset stop-color stop-opacity clip-path clip-rule mask maskUnits maskContentUnits preserveAspectRatio'.split())
PAINT_ATTRS = set('fill fill-rule fill-opacity stroke stroke-width stroke-linecap stroke-linejoin stroke-miterlimit stroke-opacity opacity stop-color stop-opacity'.split())


def local_image(value):
    return value if isinstance(value, str) and IMAGE_PATH.fullmatch(value) else ''


def read_response(client, url, limit):
    with client.stream('GET', url) as response:
        response.raise_for_status()
        if response.is_redirect:
            raise ValueError('图片来源发生跳转')
        body = bytearray()
        for chunk in response.iter_bytes():
            body.extend(chunk)
            if len(body) > limit:
                raise ValueError('图片来源超过大小限制')
        return bytes(body)


def source_images(html, css):
    assets = dict(re.findall(r'\.lg\[data-logo="([\w-]+)"\]\s*\{[^}]*background-image:\s*url\((logos/[\w-]+\.(?:png|jpg|webp|svg))\)', css))
    result = {}
    soup = BeautifulSoup(html, 'html.parser')
    for node in soup.select('[data-deal-ids]'):
        logo = node.select_one('[data-logo]')
        asset = assets.get(logo.get('data-logo')) if logo else None
        if asset:
            for identity in node.get('data-deal-ids', '').split(','):
                result.setdefault(identity, ORIGIN + asset)
    return result


def sanitize_svg(body):
    if re.search(br'<!DOCTYPE|<!ENTITY', body, re.I):
        raise ValueError('SVG 包含外部定义')
    root = ET.fromstring(body)
    if root.tag != '{http://www.w3.org/2000/svg}svg':
        raise ValueError('无效 SVG')
    nodes = list(root.iter())
    if len(nodes) > 5000:
        raise ValueError('SVG 过于复杂')
    def paint_declarations(value):
        declarations = {}
        for declaration in value.split(';'):
            key, separator, content = declaration.partition(':')
            if separator and key.strip() in PAINT_ATTRS:
                declarations[key.strip()] = content.strip()
        return declarations
    # Convert simple source class paints into inert attributes, then remove CSS.
    classes = {}
    for node in nodes:
        if node.tag != '{http://www.w3.org/2000/svg}style':
            continue
        css = re.sub(r'/\*.*?\*/', '', node.text or '', flags=re.S)
        rules = list(re.finditer(r'\.([\w-]+)\s*\{([^{}]*)\}', css))
        if re.sub(r'\.([\w-]+)\s*\{([^{}]*)\}', '', css).strip():
            raise ValueError('SVG 样式超出静态图形范围')
        for rule in rules:
            classes.setdefault(rule[1], {}).update(paint_declarations(rule[2]))
    for parent in nodes:
        for child in list(parent):
            if child.tag == '{http://www.w3.org/2000/svg}style':
                parent.remove(child)
    nodes = list(root.iter())
    for node in nodes:
        tag = node.tag.removeprefix('{http://www.w3.org/2000/svg}')
        if tag not in SVG_TAGS:
            raise ValueError('SVG 含非静态图形内容')
        # Keep only inert drawing attributes; never retain events, links or CSS.
        attributes, source_attributes = {}, {}
        for name in node.get('class', '').split():
            source_attributes.update(classes.get(name, {}))
        source_attributes.update(node.attrib)
        source_attributes.update(paint_declarations(node.get('style', '')))
        for key, value in source_attributes.items():
            if key not in SVG_ATTRS:
                continue
            if len(value) > 200_000:
                raise ValueError('SVG 属性过长')
            if 'url' in value.lower():
                if not re.fullmatch(r'url\(#[a-zA-Z_][\w.-]*\)', value):
                    raise ValueError('SVG 外部资源不可用')
            elif any(c in value for c in ['<', '>', ':', '&']):
                raise ValueError('SVG 属性无效')
            attributes[key] = value
        node.attrib.clear()
        node.attrib.update(attributes)
    ET.register_namespace('', 'http://www.w3.org/2000/svg')
    return ET.tostring(root, encoding='utf-8')


def store_image(body, svg=False):
    if svg:
        content, extension = sanitize_svg(body), '.svg'
    else:
        with Image.open(io.BytesIO(body)) as image:
            if image.format not in ['PNG', 'JPEG', 'WEBP', 'ICO'] or max(image.size) > 4096 or image.width * image.height > 8_000_000:
                raise ValueError('图片格式或尺寸无效')
            image.load()
            image = image.convert('RGBA')
            image.thumbnail((256, 256))
            output = io.BytesIO()
            image.save(output, format='WEBP', quality=92)
            content, extension = output.getvalue(), '.webp'
    directory = Path(settings().storage_dir) / 'uploads' / 'free-resources'
    directory.mkdir(parents=True, exist_ok=True)
    name = hashlib.sha256(content).hexdigest() + extension
    destination = directory / name
    reused = destination.exists() and destination.read_bytes() == content
    if not reused:
        temporary = directory / (uuid4().hex + '.tmp')
        try:
            temporary.write_bytes(content)
            temporary.replace(destination)
        finally:
            temporary.unlink(missing_ok=True)
    return '/uploads/free-resources/' + name, 'reused' if reused else 'downloaded'


def collect_images(items, client=None):
    """Image failures do not prevent text publication or remove an old local logo."""
    owned = client is None
    client = client or httpx.Client(timeout=12, follow_redirects=False, headers={'User-Agent': 'KugniCatalog/1.0 (+https://www.kugni.com)'})
    try:
        try:
            html = read_response(client, ORIGIN, 3_000_000).decode('utf-8')
            css = read_response(client, ORIGIN + 'logos.css', 200_000).decode('utf-8')
            mapping = source_images(html, css)
            if not mapping:
                raise ValueError('图片索引结构变化')
        except (httpx.HTTPError, ValueError) as exc:
            for item in items:
                item.update(imageSyncStatus='failed', imageError=type(exc).__name__)
            return items
        downloaded = {}
        for item in items:
            url = mapping.get(item['sourceId'])
            if not url:
                item['imageSyncStatus'] = 'not-provided'
                continue
            if url not in downloaded:
                try:
                    body = read_response(client, url, 2_000_000)
                    image, status = store_image(body, svg=url.endswith('.svg'))
                    downloaded[url] = dict(image=image, imageSourceUrl=url, imageSyncStatus=status)
                except (httpx.HTTPError, ValueError, OSError, ET.ParseError, Image.DecompressionBombError) as exc:
                    downloaded[url] = dict(imageSourceUrl=url, imageSyncStatus='failed', imageError=type(exc).__name__)
            item.update(downloaded[url])
        return items
    finally:
        if owned:
            client.close()


def image_summary(items):
    return {
        'withImage': sum(bool(item.get('image')) for item in items),
        'downloaded': len({item['image'] for item in items if item.get('imageSyncStatus') == 'downloaded'}),
        'reused': len({item['image'] for item in items if item.get('imageSyncStatus') == 'reused'}),
        'failed': sum(item.get('imageSyncStatus') == 'failed' for item in items),
        'notProvided': sum(item.get('imageSyncStatus') == 'not-provided' for item in items),
    }
