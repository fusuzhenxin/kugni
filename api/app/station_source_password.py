"""Yomi's documented browser password transport; no challenge solving."""
import base64

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from fastapi import HTTPException


def yomi_password(remote):
    status = remote.unpack(remote.request_raw('GET', '/api/status', authenticated=False))
    if not isinstance(status, dict): raise ValueError('登录配置格式无效')
    if status.get('turnstile_check'):
        raise HTTPException(409, '该站密码登录需要验证码，请完成站方允许的验证后重新授权')
    if not status.get('password_login_encryption_enabled'):
        return {'password': remote.auth['password']}
    key = remote.unpack(remote.request_raw('GET', '/api/user/login/encryption-key', authenticated=False))
    if not isinstance(key, dict) or not isinstance(key.get('public_key'), str) or not isinstance(key.get('kid'), str):
        raise ValueError('登录加密公钥格式无效')
    public = serialization.load_pem_public_key(key['public_key'].encode())
    if not isinstance(public, rsa.RSAPublicKey) or public.key_size < 2048:
        raise ValueError('登录加密公钥不受支持')
    plain = remote.auth['password'].encode()
    if len(plain) > public.key_size // 8 - 66:
        raise HTTPException(409, '该密码长度需要站方交互式登录授权')
    encoded = public.encrypt(plain, padding.OAEP(mgf=padding.MGF1(hashes.SHA256()), algorithm=hashes.SHA256(), label=None))
    return {'password_encrypted': base64.b64encode(encoded).decode(), 'encryption_key_id': key['kid']}
