"""Editable test content and immutable, credential-free execution snapshots."""
import copy
import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import select

from .models import Record

SHARED = Path(__file__).resolve().parents[2] / 'shared'
MAX_QUESTIONS = 100
KINDS = {'糖果测试': 'candy', '鹈鹕测试': 'pelican'}


@lru_cache(maxsize=1)
def defaults():
    return json.loads((SHARED / 'test-content-defaults.json').read_text(encoding='utf-8'))


@lru_cache(maxsize=1)
def original_bank():
    return json.loads((SHARED / 'candy-questions.json').read_text(encoding='utf-8'))


def seed_content(db):
    """A marker prevents deleted questions reappearing after restart."""
    marker = 'config-test-content-initialized'
    if db.get(Record, marker): return
    if not db.scalar(select(Record.id).where(Record.module == 'candy-questions').limit(1)):
        bank = original_bank()
        for order, values in enumerate(bank['questions']):
            category, prompt, options, answer, explanation, title, slug, budget, level = values
            db.add(Record(id='candy-question-' + slug, module='candy-questions', slug=slug,
                name=title, status='启用', data={'name': title, 'category': bank['categories'][category],
                'question': prompt, **dict(zip(['optionA','optionB','optionC','optionD'], options)),
                'correctAnswer': chr(65 + answer), 'explanation': explanation, 'sort': (order + 1) * 10,
                'maxTokens': budget, 'level': level, 'status': '启用'}))
    for kind, data in defaults().items():
        if not db.scalar(select(Record.id).where(Record.module == 'test-prompts', Record.slug == kind)):
            db.add(Record(id='test-prompt-' + kind, module='test-prompts', slug=kind,
                          name=data['name'], status='启用', data={**data, 'status': '启用'}))
    db.add(Record(id=marker, module='system', name='测试题库与提示词已初始化', status='启用'))
    db.flush()


def integer(data, field, minimum, maximum, default=None):
    value = data.get(field)
    if value in [None, '']:
        data[field] = default
        return
    try:
        number = float(value)
        if isinstance(value, bool) or not number.is_integer() or not minimum <= number <= maximum: raise ValueError()
    except (ValueError, TypeError, OverflowError):
        raise HTTPException(422, f'{field} 需要 {minimum}–{maximum} 之间的整数')
    data[field] = int(number)


def validate_content(db, module, data, existing=None):
    if not isinstance(data.get('name'), str) or not 1 <= len(data['name'].strip()) <= 240:
        raise HTTPException(422, '名称需要 1–240 个字符')
    if not isinstance(data.get('referenceNotes', ''), str): raise HTTPException(422, '参考说明需要文本')
    if module == 'candy-questions':
        for field in ['name', 'question', 'optionA', 'optionB', 'optionC', 'optionD', 'explanation']:
            if not isinstance(data.get(field), str) or not data[field].strip():
                raise HTTPException(422, '请完整填写题目、四个选项、标准答案和解析')
            data[field] = data[field].strip()
        if data.get('category') not in original_bank()['categories'] or data.get('correctAnswer') not in list('ABCD'):
            raise HTTPException(422, '请选择有效题目分类和 A–D 标准答案')
        if len({data['option' + c] for c in 'ABCD'}) != 4:
            raise HTTPException(422, '四个选项不能重复')
        if data.get('status') not in ['启用', '停用']: raise HTTPException(422, '请选择启用或停用')
        integer(data, 'sort', 0, 1000000, 0)
        token_setting(data)
        others = list(db.scalars(select(Record).where(Record.module == module, Record.status == '启用', Record.id != (existing.id if existing else ''))))
        if data['status'] == '启用' and len(others) >= MAX_QUESTIONS:
            raise HTTPException(409, '最多同时启用 100 道糖果测试题目')
    else:
        if not existing or existing.slug not in ['candy', 'pelican']: raise HTTPException(422, '只能编辑内置测试提示词')
        if data.get('slug', existing.slug) != existing.slug: raise HTTPException(422, '不能更换提示词对应的测试类型')
        if data.get('status', '启用') != '启用': raise HTTPException(422, '提示词必须保持启用')
        template = data.get('promptTemplate')
        if not isinstance(template, str) or not template.strip(): raise HTTPException(422, '请填写提示词')
        variables = set(re.findall(r'\{([a-zA-Z_][a-zA-Z0-9_]*)\}', template))
        required = {'question', 'options'} if existing.slug == 'candy' else {'verification_code'}
        if variables != required:
            raise HTTPException(422, '必须保留且只能使用这些变量：' + '、'.join('{' + key + '}' for key in sorted(required)))
        token_setting(data, default=defaults()[existing.slug]['maxTokens'])
        data.update(slug=existing.slug, status='启用', promptTemplate=template.strip())


def digest(value):
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def read_snapshot(db, kind):
    slug = KINDS[kind]
    prompt = db.scalar(select(Record).where(Record.module == 'test-prompts', Record.slug == slug, Record.status == '启用'))
    if not prompt: raise HTTPException(409, '测试提示词尚未配置，请联系管理员')
    config = {'kind': kind, 'template': {k: prompt.data.get(k) for k in ['promptTemplate','maxTokens','referenceNotes']},
              'templateId': prompt.id, 'templateVersion': prompt.version}
    if kind == '糖果测试':
        records = list(db.scalars(select(Record).where(Record.module == 'candy-questions', Record.status == '启用')))
        records.sort(key=lambda r: (int(r.data.get('sort') or 0), r.created_at, r.id))
        config['questions'] = [{'id': r.id, 'version': r.version, 'name': r.name,
                                **{key: r.data.get(key) for key in ['category','question','optionA','optionB','optionC','optionD','correctAnswer','explanation','maxTokens','level']}}
                               for r in records[:MAX_QUESTIONS]]
        config['categories'] = original_bank()['categories']
    config['version'] = digest(config)
    return config


def token_setting(data, default=None):
    value = data.get('maxTokens')
    if not isinstance(value, bool) and value in [0, '0']:
        data['maxTokens'] = 0
    else:
        integer(data, 'maxTokens', 16, 2147483647, default)


def output_budget(config, question=None):
    if config.get('outputPolicy') == 'provider-default': return None
    value = question.get('maxTokens') if question else None
    if value in [None, '']: value = config['template']['maxTokens']
    return None if value == 0 else value


def snapshots(db, items, unlimited_output=False):
    content = {kind: read_snapshot(db, kind) for kind in set(items) if kind in KINDS}
    if unlimited_output:
        for config in content.values():
            config['sourceVersion'] = config.pop('version')
            config['outputPolicy'] = 'provider-default'
            config['version'] = digest(config)
    return content


def current_snapshot(kind, snapshot=None):
    if snapshot is not None: return copy.deepcopy(snapshot)
    from .db import SessionLocal
    with SessionLocal() as db: return read_snapshot(db, kind)


def render_prompt(template, variables):
    # Single pass: braces in the question/answer data never expand as variables.
    return re.sub(r'\{([a-zA-Z_][a-zA-Z0-9_]*)\}', lambda m: str(variables.get(m[1], m[0])), template)


def public_metadata(db):
    config = read_snapshot(db, '糖果测试')
    total = len(config['questions'])
    return {'candy': {'total': total, 'categories': config['categories'], 'version': config['version'],
             'categoryOrder': [config['categories'].index(q['category']) for q in config['questions']],
             'countChoices': list(dict.fromkeys([*[n for n in [5,10,15,20] if n <= total], *([total] if total else [])]))}}
