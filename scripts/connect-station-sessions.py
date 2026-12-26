"""Import explicitly exported station HARs; raw archives never leave this PC.

Usage: api/.venv/Scripts/python.exe scripts/connect-station-sessions.py --inspect
       api/.venv/Scripts/python.exe scripts/connect-station-sessions.py --apply
"""
import argparse
import base64
import ctypes
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT / '.runtime'
INBOX = RUNTIME / 'account-reconnect-20261213' / 'inbox'
sys.path.insert(0, str(ROOT / 'api'))
sys.path.insert(0, str(RUNTIME / 'ssh-lib'))

from app.station_session_import import MAX_ARCHIVE, session_from_har


class Blob(ctypes.Structure):
    _fields_ = [('cbData', ctypes.c_ulong), ('pbData', ctypes.POINTER(ctypes.c_ubyte))]


def protect(data, *, decrypt=False):
    buffer = ctypes.create_string_buffer(data)
    source = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_ubyte)))
    output = Blob()
    fn = ctypes.windll.crypt32.CryptUnprotectData if decrypt else ctypes.windll.crypt32.CryptProtectData
    if not fn(ctypes.byref(source), None, None, None, None, 1, ctypes.byref(output)):
        raise RuntimeError('Windows 凭证保护不可用')
    try:
        return ctypes.string_at(output.pbData, output.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(output.pbData)


def remote(client, payload):
    # Executable source is trusted project code, not content from a HAR. Secrets
    # are supplied only through SSH stdin, never shell arguments or remote files.
    module_source = (ROOT / 'api/app/station_session_import.py').read_text(encoding='utf-8')
    server_source = (ROOT / 'scripts/station-session-import-server.py').read_text(encoding='utf-8')
    bootstrap = ('import json,sys,types\n'
                 'module=types.ModuleType("app.station_session_import")\n'
                 'module.__package__="app"\n'
                 'sys.modules[module.__name__]=module\n'
                 'exec(' + repr(module_source) + ',module.__dict__)\n'
                 + server_source + '\nprint(json.dumps(execute(json.load(sys.stdin)),ensure_ascii=False))\n')
    encoded = base64.b64encode(bootstrap.encode()).decode('ascii')
    command = ('cd /opt/kugni/current && docker compose --env-file /opt/kugni/shared/production.env exec -T api '
               'python -c "import base64;exec(base64.b64decode(\'' + encoded + '\'))"')
    stdin, stdout, stderr = client.exec_command(command, timeout=240)
    stdin.write(json.dumps(payload)); stdin.flush(); stdin.channel.shutdown_write()
    output = stdout.read(2_000_000)
    # Remote stderr can contain arbitrary exception text; don't print it.
    stderr.read(100_000)
    if stdout.channel.recv_exit_status() != 0:
        raise RuntimeError('服务器导入命令失败；未输出可能包含凭证的诊断内容')
    return json.loads(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--inspect', action='store_true', help='只核对服务器账号，不修改凭证')
    mode.add_argument('--apply', action='store_true', help='验证并导入目录中的 HAR，然后触发采集')
    parser.add_argument('--input-dir', type=Path, default=INBOX)
    parser.add_argument('--allow-identity-update', action='store_true', help='验证 HAR 的准确用户 ID 后绑定实际导出的账号；不复用旧账号密码')
    parser.add_argument('--station', action='append', choices=['yomi-api', 'sidrune', 'hajimi', 'beiluo-api', 'hubway'], help='只处理指定站点，可重复指定')
    args = parser.parse_args()
    if sys.platform != 'win32':
        raise RuntimeError('此入口使用当前 Windows 用户加密的 SSH 凭证，请在本机运行')
    import paramiko
    auth = json.loads(protect((RUNTIME / 'server-auth.bin').read_bytes(), decrypt=True))
    client = paramiko.SSHClient()
    client.load_host_keys(str(RUNTIME / 'server-known-hosts'))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    try:
        client.connect(auth['host'], port=auth['port'], username=auth['user'], password=auth['password'],
                       timeout=30, banner_timeout=60, auth_timeout=90, look_for_keys=False, allow_agent=False)
        configs = remote(client, {'mode': 'inspect'})
        if args.inspect:
            print(json.dumps(configs, ensure_ascii=False, indent=2))
            return
        packets = {}
        for slug, config in configs.items():
            if args.station and slug not in args.station: continue
            path = args.input_dir / (slug + '.har')
            if not path.exists():
                print(slug + ': 等待一次性授权文件')
                continue
            if path.stat().st_size > MAX_ARCHIVE:
                print(slug + ': HAR 超过 64MB，请清空网络记录后只刷新一次再导出')
                continue
            try:
                archive = json.loads(path.read_text(encoding='utf-8-sig'))
                session = session_from_har(archive, config['baseUrl'], config['adapter'])
                del archive
            except Exception:
                print(slug + ': 文件未包含可导入的账号请求，请按说明重新导出；未输出文件内容')
                continue
            packets[slug] = {'accountId': config['id'], 'version': config['version'], 'baseUrl': config['baseUrl'], 'session': session}
            renewable = bool(session.get('refreshToken') or any(c['name'] == 'new_api_refresh' for c in session.get('cookies', [])))
            print(slug + ': 已在本机提取必要凭证' + ('，含续期凭证' if renewable else '，未包含续期凭证'))
        if not packets:
            print('没有导入任何会话，服务器凭证保持原状。')
            return
        if not args.apply:
            print('仅检查完成。指定 --apply 才会发送必要凭证并验证账号。')
            return
        folder = RUNTIME / 'account-reconnect-20261213'
        folder.mkdir(parents=True, exist_ok=True)
        (folder / 'session-packets.bin').write_bytes(protect(json.dumps(packets).encode()))
        result = remote(client, {'mode': 'apply', 'packets': packets, 'allowIdentityUpdate': args.allow_identity_update})
        print(json.dumps(result, ensure_ascii=False, indent=2))
    finally:
        client.close()


if __name__ == '__main__':
    try:
        main()
    except Exception:
        print('连接或导入未完成；为避免泄露凭证，未输出原始错误。请先检查 SSH、文件格式及账号状态。', file=sys.stderr)
        raise SystemExit(1)
