import io
import xml.etree.ElementTree as ET
from pathlib import Path

import httpx
import pytest
from PIL import Image
from sqlalchemy import select

from app.config import settings
from app.db import SessionLocal
from app.free_resource_images import ORIGIN, collect_images, image_summary, sanitize_svg, source_images, store_image
from app.free_resources import normalize_payload, publish_offers
from app.models import Record
from .conftest import login
from .test_free_resources import feed


SVG = b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#345abc" d="M0 0h24v24H0z"/></svg>'
HTML = '<div data-deal-ids="free-api,second"><i data-logo="example"></i></div>'
CSS = '.lg[data-logo="example"]{background-image:url(logos/example.svg);background-color:#fff}'


def test_fixed_source_mapping_downloads_shared_asset_once_and_reuses_local_file():
    paths = []
    def transport(request):
        paths.append(str(request.url))
        body = {ORIGIN: HTML.encode(), ORIGIN+'logos.css': CSS.encode(), ORIGIN+'logos/example.svg': SVG}[str(request.url)]
        return httpx.Response(200, content=body)
    with httpx.Client(transport=httpx.MockTransport(transport)) as client:
        items = collect_images([{'sourceId': v} for v in ['free-api', 'second', 'missing']], client)
        assert paths.count(ORIGIN+'logos/example.svg') == 1
        assert items[0]['image'] == items[1]['image']
        assert items[2]['imageSyncStatus'] == 'not-provided'
        assert (Path(settings().storage_dir) / items[0]['image'].lstrip('/')).read_bytes().startswith(b'<svg')
        again = collect_images([{'sourceId': 'free-api'}], client)
        assert again[0]['imageSyncStatus'] == 'reused'
        assert image_summary(items)['withImage'] == 2
    # Traversal or off-origin image references in source CSS are never fetched.
    assert not source_images(HTML, CSS.replace('logos/example.svg', '../private.svg'))
    assert not source_images(HTML, CSS.replace('logos/example.svg', 'https://evil.example/logo.svg'))


def test_svg_is_inert_and_raster_is_reencoded_without_metadata():
    styled = sanitize_svg(SVG.replace(b'<path ', b'<defs><style>.logo { fill: #fff; }</style></defs><path class="logo" ').replace(b'fill="#345abc" ', b''))
    assert b'fill="#fff"' in styled and b'<style' not in styled and b'class=' not in styled
    clean = sanitize_svg(SVG.replace(b'<path ', b'<path onclick="alert(1)" style="filter:url(https://evil.example)" '))
    assert b'onclick' not in clean and b'style=' not in clean and b'evil.example' not in clean
    for unsafe in [
        SVG.replace(b'<path ', b'<script/> <path '),
        SVG.replace(b'fill="#345abc"', b'fill="url(https://evil.example/a)"'),
        b'<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///secret">]>' + SVG,
    ]:
        with pytest.raises((ValueError, ET.ParseError)): sanitize_svg(unsafe)
    image = Image.new('RGBA', (400, 300), '#345abc')
    output = io.BytesIO(); image.save(output, 'PNG')
    path, _ = store_image(output.getvalue())
    with Image.open(Path(settings().storage_dir) / path.lstrip('/')) as saved:
        assert saved.format == 'WEBP' and max(saved.size) == 256


def test_failed_or_redirected_image_does_not_abort_text_collection():
    for response in [httpx.Response(302, headers={'location': 'https://evil.example/'}), httpx.Response(200, content=b'not an image')]:
        def transport(request):
            if str(request.url) == ORIGIN: return httpx.Response(200, text=HTML)
            if str(request.url) == ORIGIN+'logos.css': return httpx.Response(200, text=CSS)
            return response
        with httpx.Client(transport=httpx.MockTransport(transport)) as client:
            result = collect_images([{'sourceId': 'free-api', 'name': 'retained'}], client)
        assert result[0]['imageSyncStatus'] == 'failed' and result[0]['name'] == 'retained'
        assert not result[0].get('image')


def test_admin_image_replacement_removal_and_failed_sync_preserve_previous_image(client):
    collected, _ = store_image(SVG, svg=True)
    replacement, _ = store_image(SVG.replace(b'#345abc', b'#987654'), svg=True)
    values = normalize_payload(feed())
    values[0]['image'] = collected
    with SessionLocal() as db:
        publish_offers(db, values); db.commit()
        identity = db.scalar(select(Record).where(Record.module == 'free-resources')).id
        publish_offers(db, normalize_payload(feed())); db.commit()
        assert db.get(Record, identity).data['image'] == collected
    login(client)
    endpoint = '/api/v1/admin/records/free-resources/'+identity+'/'
    assert client.patch(endpoint, json={'values': {'image': replacement}}).status_code == 200
    with SessionLocal() as db:
        publish_offers(db, values, preserve=True); db.commit()
        assert db.get(Record, identity).data['image'] == replacement
    assert client.get('/api/v1/public/free-resources/').json()['items'][0]['image'] == replacement
    assert client.get(replacement).status_code == 200
    assert client.patch(endpoint, json={'values': {'image': 'https://evil.example/logo.png'}}).status_code == 422
    assert client.patch(endpoint, json={'values': {'image': ''}}).status_code == 200
    with SessionLocal() as db:
        publish_offers(db, values, preserve=True); db.commit()
        assert db.get(Record, identity).data['image'] == ''
    assert client.get('/api/v1/public/free-resources/').json()['items'][0]['image'] == ''
