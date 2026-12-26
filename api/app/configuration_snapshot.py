"""Refresh an existing configuration-only snapshot from an observed price catalog."""
from datetime import timedelta
from collections import defaultdict
from .models import now


def from_catalog(catalog, base):
    # Configuration is never treated as a successful live call or uptime sample.
    groups=defaultdict(set)
    for row in catalog.get('rows',[]):
        cells=row.get('cells')or[]
        if len(cells)<2 or not str(cells[0]).strip():continue
        groups[str(cells[1])].add(str(cells[0]).strip())
    at=catalog.get('collectedAt')
    if not at or not groups:return None
    from .station_sources import stamp
    instant=stamp(at)
    if not instant:return None
    return {'sourceType':'New API 公开配置','sourceUrl':catalog.get('sourceUrl')or base.rstrip('/')+'/api/pricing',
            'collectedAt':at,'expiresAt':(instant+timedelta(hours=24)).replace(tzinfo=None).isoformat(),
            'historyKind':'configuration','scope':'configuration',
            'channels':[{'id':'configuration:'+name,'name':name,'group':name,'status':'配置开放',
                         'modelIds':sorted(ids),'note':'公开目录配置；未执行调用，不提供可用率或响应时间'}for name,ids in sorted(groups.items())]}
