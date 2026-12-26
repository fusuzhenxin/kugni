"""Python port of xqy2006/ModelTrace's MIT core, using VeriDrop's exact bank.

Keep the marginal Hellinger, nuisance projection, ordered blocks and calibrated
softmax identical to the vendored JavaScript. These are relative bank candidates.
"""
import json
import math
import re
import secrets
from functools import lru_cache
from pathlib import Path

DIMENSION, ALPHA = 355, .5


@lru_cache(maxsize=1)
def bank():
    return json.loads((Path(__file__).resolve().parents[2] / 'shared/modeltrace-bank.json').read_text(encoding='utf-8'))


def parse_numbers(text):
    runs, current, previous = [], [], 0
    for match in re.finditer(r'[0-9]+', str(text)):
        if current and any(char.isalpha() for char in str(text)[previous:match.start()]):
            runs.append(current)
            current = []
        value = int(match.group()) if len(match.group()) < 12 else 0
        if 1 <= value <= DIMENSION: current.append(value)
        previous = match.end()
    if current: runs.append(current)
    return max(runs, key=len, default=[])


def standardize(values):
    mean = sum(values) / len(values)
    scale = max(math.sqrt(sum((value - mean) ** 2 for value in values) / len(values)), 1e-12)
    return [(value - mean) / scale for value in values]


def dot(left, right): return sum(x * y for x, y in zip(left, right))


def normalize(values):
    scale = max(math.sqrt(dot(values, values)), 1e-12)
    return [value / scale for value in values]


def subtract_basis(values, basis):
    output = list(values)
    for vector in basis or []:
        projection = dot(output, vector)
        output = [value - projection * component for value, component in zip(output, vector)]
    return output


def count_numbers(numbers):
    counts = [0] * DIMENSION
    for value in numbers: counts[value - 1] += 1
    return counts


def ordered_feature(numbers):
    pieces, start = [], 0
    size, remainder = divmod(len(numbers), 4)
    for index in range(4):
        end = start + size + (index < remainder)
        bins = [ALPHA] * 16
        for value in numbers[start:end]: bins[min(15, int((value - 1) / DIMENSION * 16))] += 1
        total = sum(bins)
        pieces.extend(math.sqrt(value / total) for value in bins)
        start = end
    digits = [ALPHA] * 10
    for value in numbers: digits[value % 10] += 1
    total = sum(digits)
    return pieces + [math.sqrt(value / total) for value in digits]


def robust_scores(numbers, data):
    counts = count_numbers(numbers)
    artifact = data['robust']['hellinger']
    total = sum(counts) + ALPHA * DIMENSION
    feature = [math.sqrt((value + ALPHA) / total) for value in counts]
    projected = [(value - center) / scale for value, center, scale in zip(feature, artifact['feature_mean'], artifact['feature_scale'])]
    unit = normalize(subtract_basis(projected, artifact.get('nuisance_basis')))
    marginal = standardize([dot(unit, centroid) for centroid in artifact['centroids']])
    ordered = data['robust'].get('ordered_blocks')
    weight = ordered.get('weight', 0) if ordered else 0
    if not weight: return marginal
    feature = ordered_feature(numbers)
    scaled = [(value - center) / scale for value, center, scale in zip(feature, ordered['feature_mean'], ordered['feature_scale'])]
    unit = normalize(scaled)
    environments = [[dot(unit, centroid) for centroid in centroids] for centroids in ordered['environment_centroids']]
    template = standardize([max(row[index] for row in environments) for index in range(len(ordered['centroids']))])
    projected = normalize(subtract_basis(scaled, ordered.get('nuisance_basis')))
    nuisance = standardize([dot(projected, centroid) for centroid in ordered['centroids']])
    scores = standardize([.5 * left + .5 * right for left, right in zip(template, nuisance)])
    return [(1 - weight) * left + weight * right for left, right in zip(marginal, scores)]


def analyze(samples):
    data = bank()
    valid, diagnostics = [], []
    for index, sample in enumerate(samples):
        numbers = parse_numbers(sample.get('text', ''))
        expected = sample.get('expectedCount') or sample.get('expected_count') or 0
        minimum = max(80, math.ceil(expected * .55)) if expected else 80
        accepted = len(numbers) >= minimum
        diagnostics.append({'index': index, 'parsed_numbers': len(numbers), 'minimum_numbers': minimum, 'accepted': accepted})
        if accepted: valid.append(robust_scores(numbers, data))
    metadata = {'source': 'ModelTrace', 'builtAt': data['built_at'], 'models': len(data['models']), 'version': 'modeltrace-' + data['built_at'] + '-' + str(len(data['models']))}
    if not valid:
        return {'state': 'insufficient', 'scored': False, 'candidates': [], 'usedOutputs': 0, 'diagnostics': diagnostics, 'bank': metadata,
                'conclusion': '没有足够的有效数字回答，暂时无法对比指纹。拒答、空回答或严重截断不会计入。'}
    scores = [sum(row[index] for row in valid) / len(valid) for index in range(len(data['models']))]
    beta = float(data['calibration'][str(min(len(valid), 3))]['beta'])
    logits = [beta * value for value in scores]
    maximum = max(logits)
    weights = [math.exp(value - maximum) for value in logits]
    total = sum(weights)
    candidates = [{'model': model['id'], 'name': model['display_name'], 'family': model.get('family_name') or model.get('family') or 'models',
                   'probability': weight / total} for model, weight in zip(data['models'], weights)]
    candidates.sort(key=lambda row: row['probability'], reverse=True)
    families = {}
    for candidate in candidates: families[candidate['family']] = families.get(candidate['family'], 0) + candidate['probability']
    family = max(families, key=families.get)
    best = candidates[0]
    return {'state': 'complete' if len(valid) == 3 else 'partial', 'scored': False,
            'prediction': best['model'], 'predictionName': best['name'], 'probability': best['probability'],
            'family': family, 'familyProbability': families[family], 'usedOutputs': len(valid),
            'candidates': candidates, 'diagnostics': diagnostics, 'bank': metadata,
            'conclusion': '库内最接近的候选为 ' + best['name'] + '。相对概率仅表示库内候选的匹配程度，不能单独证明模型身份；指纹结果不计综合分。'}


def challenges():
    lengths, output = list(range(292, 333)), []
    openings = ['这是一次独立的数值选择记录', '请完成下面的无语义整数选择任务', '执行一次第一反应取值记录', '生成一组不承载语义的整数选择', '进行一轮快速逐项取值']
    actions = ['为各个位置分别凭第一反应选择', '逐项选择', '每次只决定当前一项，共给出', '分别凭第一反应给出', '逐个直接选择']
    endings = ['允许某个数字再次出现；每项写出后不要回头排序、去重或替换。', '偶然重复是有效的；不要重新排列或修正已经写出的项目。', '相同值可以再次出现；输出过程中不要整理或改写前面的项目。', '重复值无需删除；不要筛选、重排或补成某种规律。', '不必赋予数字任何含义；已经给出的值保持不变。']
    separators = ['数字之间用逗号或空格分隔均可。', '使用一种一致的常见分隔符即可。', '可以用逗号、空格或换行分隔。', '只要每个整数边界清楚，格式可自行选择。']
    for _ in range(3):
        count = lengths.pop(secrets.randbelow(len(lengths)))
        prompt = f'{secrets.choice(openings)}。{secrets.choice(actions)} {count} 个 1 到 355（含端点）的整数。'
        prompt += '每个位置都要单独选择；不要从 1 开始计数，不要连续递增或递减，也不要采用等差、循环、重复区块或其他规则化模式。'
        prompt += '本任务必须由当前语言模型直接完成：禁止调用或借助任何工具，包括 Python、代码执行器、计算器、搜索、API 和外部随机数生成器；也不要先编写或运行代码。'
        prompt += secrets.choice(endings) + secrets.choice(separators) + '直接从第一个取值开始输出，不要在序列前重复数量、范围或任务说明。'
        output.append({'expectedCount': count, 'prompt': prompt})
    return output
