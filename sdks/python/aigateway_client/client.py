"""AIGateway Python client with sync and async support."""

from __future__ import annotations

import json
import time
from typing import AsyncIterator, Optional

import httpx

from aigateway_client.types import (
    AIGatewayClientOptions,
    ChatCompleteRequest,
    ChatCompleteResponse,
    ChatChoice,
    ChatMessage,
    EmbeddingData,
    EmbeddingRequest,
    EmbeddingResponse,
    GatewayError,
    ModelInfo,
    ModelListResponse,
    StreamChoice,
    StreamChunk,
    Usage,
    ProviderInfo,
    ProviderListResponse,
    AccountInfo,
    AccountListResponse,
    ApiKeyInfo,
    ApiKeyListResponse,
    ApiKeyCreateResponse,
    GatewayMetrics,
    HealthStatus,
    PluginInfo,
    PluginListResponse,
    TenantInfo,
    TenantListResponse,
    AuditEntry,
    AuditListResponse,
)


def _parse_chat_response(data: dict) -> ChatCompleteResponse:
    return ChatCompleteResponse(
        id=data["id"],
        object=data["object"],
        created=data["created"],
        model=data["model"],
        choices=tuple(
            ChatChoice(
                index=c["index"],
                message=ChatMessage(
                    role=c["message"]["role"],
                    content=c["message"]["content"],
                ),
                finish_reason=c.get("finish_reason"),
            )
            for c in data["choices"]
        ),
        usage=Usage(
            prompt_tokens=data["usage"]["prompt_tokens"],
            completion_tokens=data["usage"]["completion_tokens"],
            total_tokens=data["usage"]["total_tokens"],
        ),
    )


class AIGatewayClient:
    """Synchronous AIGateway client."""

    def __init__(self, options: AIGatewayClientOptions) -> None:
        self._base_url = options.base_url.rstrip("/")
        self._api_key = options.api_key
        self._timeout = options.timeout
        self._max_retries = options.max_retries

    def _headers(self) -> dict[str, str]:
        headers = {"content-type": "application/json"}
        if self._api_key:
            headers["authorization"] = f"Bearer {self._api_key}"
        return headers

    def chat_complete(self, request: ChatCompleteRequest) -> ChatCompleteResponse:
        body = {
            "model": request.model,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            "stream": False,
        }
        if request.max_tokens is not None:
            body["max_tokens"] = request.max_tokens
        if request.temperature is not None:
            body["temperature"] = request.temperature

        return self._request("POST", "/v1/chat/completions", body, _parse_chat_response)

    def embeddings(self, request: EmbeddingRequest) -> EmbeddingResponse:
        body = {"model": request.model, "input": request.input}
        return self._request("POST", "/v1/embeddings", body, self._parse_embedding_response)

    def models(self) -> ModelListResponse:
        return self._request("GET", "/v1/models", None, self._parse_models_response)

    # -------------------------------------------------------------------------
    # Management API — Providers
    # -------------------------------------------------------------------------

    def list_providers(self) -> ProviderListResponse:
        return self._request("GET", "/providers", None, self._parse_providers_response)

    def get_provider(self, provider_id: str) -> dict:
        return self._request("GET", f"/providers/{provider_id}", None, lambda d: d)

    def enable_provider(self, provider_id: str) -> dict:
        return self._request("POST", f"/providers/{provider_id}/enable", None, lambda d: d)

    def disable_provider(self, provider_id: str) -> dict:
        return self._request("POST", f"/providers/{provider_id}/disable", None, lambda d: d)

    # -------------------------------------------------------------------------
    # Management API — Accounts
    # -------------------------------------------------------------------------

    def list_accounts(self) -> AccountListResponse:
        return self._request("GET", "/accounts", None, self._parse_accounts_response)

    def get_account(self, account_id: str) -> dict:
        return self._request("GET", f"/accounts/{account_id}", None, lambda d: d)

    # -------------------------------------------------------------------------
    # Management API — API Keys
    # -------------------------------------------------------------------------

    def list_api_keys(self) -> ApiKeyListResponse:
        return self._request("GET", "/api-keys", None, self._parse_api_keys_response)

    def create_api_key(self, name: str) -> ApiKeyCreateResponse:
        return self._request("POST", "/api-keys", {"name": name}, self._parse_api_key_create_response)

    def revoke_api_key(self, key_id: str) -> dict:
        return self._request("POST", f"/api-keys/{key_id}/revoke", None, lambda d: d)

    # -------------------------------------------------------------------------
    # Management API — Metrics
    # -------------------------------------------------------------------------

    def metrics(self) -> GatewayMetrics:
        return self._request("GET", "/metrics", None, self._parse_metrics_response)

    # -------------------------------------------------------------------------
    # Management API — Health
    # -------------------------------------------------------------------------

    def health(self) -> HealthStatus:
        return self._request("GET", "/healthz", None, self._parse_health_response)

    def is_ready(self) -> bool:
        try:
            with httpx.Client(timeout=self._timeout) as client:
                response = client.get(f"{self._base_url}/readyz", headers=self._headers())
                return response.status_code == 200
        except Exception:
            return False

    # -------------------------------------------------------------------------
    # Management API — Plugins
    # -------------------------------------------------------------------------

    def list_plugins(self) -> PluginListResponse:
        return self._request("GET", "/plugins", None, self._parse_plugins_response)

    def get_plugin(self, plugin_id: str) -> dict:
        return self._request("GET", f"/plugins/{plugin_id}", None, lambda d: d)

    def reload_plugin(self, plugin_id: str) -> dict:
        return self._request("POST", f"/plugins/{plugin_id}/reload", None, lambda d: d)

    def remove_plugin(self, plugin_id: str) -> dict:
        return self._request("DELETE", f"/plugins/{plugin_id}", None, lambda d: d)

    # -------------------------------------------------------------------------
    # Management API — Tenants
    # -------------------------------------------------------------------------

    def list_tenants(self) -> TenantListResponse:
        return self._request("GET", "/tenants", None, self._parse_tenants_response)

    def get_tenant(self, tenant_id: str) -> dict:
        return self._request("GET", f"/tenants/{tenant_id}", None, lambda d: d)

    # -------------------------------------------------------------------------
    # Management API — Audit
    # -------------------------------------------------------------------------

    def audit(self, limit: int = 50, event_type: Optional[str] = None) -> AuditListResponse:
        path = f"/audit?limit={limit}"
        if event_type:
            path += f"&type={event_type}"
        return self._request("GET", path, None, self._parse_audit_response)

    def _request(self, method: str, path: str, body: Optional[dict], parser):
        last_error: Optional[GatewayError] = None

        for attempt in range(self._max_retries + 1):
            try:
                with httpx.Client(timeout=self._timeout) as client:
                    response = client.request(
                        method,
                        f"{self._base_url}{path}",
                        headers=self._headers(),
                        json=body,
                    )

                    if response.status_code == 429:
                        retry_after = response.headers.get("retry-after")
                        if retry_after:
                            delay = int(retry_after)
                        else:
                            delay = min(1000 * (2 ** attempt), 30000) / 1000
                        time.sleep(delay)
                        continue

                    if response.status_code >= 400:
                        data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
                        raise GatewayError(
                            status=response.status_code,
                            message=data.get("message", response.text),
                            code=data.get("code"),
                        )

                    return parser(response.json())

            except GatewayError as e:
                last_error = e
                if e.status >= 500 and attempt < self._max_retries:
                    time.sleep(min(1000 * (2 ** attempt), 30000) / 1000)
                    continue
                raise

        raise last_error or GatewayError(status=0, message="Max retries exceeded")

    @staticmethod
    def _parse_embedding_response(data: dict) -> EmbeddingResponse:
        return EmbeddingResponse(
            object=data["object"],
            data=tuple(
                EmbeddingData(
                    object=d["object"],
                    embedding=tuple(d["embedding"]),
                    index=d["index"],
                )
                for d in data["data"]
            ),
            model=data["model"],
            usage=Usage(
                prompt_tokens=data["usage"]["prompt_tokens"],
                completion_tokens=data["usage"]["completion_tokens"],
                total_tokens=data["usage"]["total_tokens"],
            ),
        )

    @staticmethod
    def _parse_models_response(data: dict) -> ModelListResponse:
        return ModelListResponse(
            object=data["object"],
            data=tuple(
                ModelInfo(
                    id=m["id"],
                    object=m["object"],
                    created_by=m.get("created_by", ""),
                    owned_by=m.get("owned_by", ""),
                )
                for m in data["data"]
            ),
        )

    @staticmethod
    def _parse_providers_response(data: dict) -> ProviderListResponse:
        return ProviderListResponse(
            providers=tuple(
                ProviderInfo(
                    id=p["id"],
                    name=p["name"],
                    type=p["type"],
                    enabled=p["enabled"],
                    base_url=p.get("baseUrl"),
                    models=tuple(p.get("models", [])) if p.get("models") else None,
                )
                for p in data.get("providers", [])
            ),
            total=data.get("total", 0),
        )

    @staticmethod
    def _parse_accounts_response(data: dict) -> AccountListResponse:
        return AccountListResponse(
            accounts=tuple(
                AccountInfo(
                    id=a["id"],
                    provider_id=a["providerId"],
                    enabled=a["enabled"],
                    status=a.get("status"),
                )
                for a in data.get("accounts", [])
            ),
            total=data.get("total", 0),
        )

    @staticmethod
    def _parse_api_keys_response(data: dict) -> ApiKeyListResponse:
        return ApiKeyListResponse(
            keys=tuple(
                ApiKeyInfo(
                    id=k["id"],
                    name=k["name"],
                    key_type=k.get("keyType", "api"),
                    enabled=k["enabled"],
                    created_at=k.get("createdAt"),
                )
                for k in data.get("keys", [])
            ),
            total=data.get("total", 0),
        )

    @staticmethod
    def _parse_api_key_create_response(data: dict) -> ApiKeyCreateResponse:
        return ApiKeyCreateResponse(
            id=data.get("id", ""),
            key=data.get("key", ""),
        )

    @staticmethod
    def _parse_metrics_response(data: dict) -> GatewayMetrics:
        requests = data.get("requests", {})
        latency = data.get("latency", {})
        cache = data.get("cache", {})
        return GatewayMetrics(
            requests_total=requests.get("total"),
            requests_success=requests.get("success"),
            requests_errors=requests.get("errors"),
            latency_p50=latency.get("p50"),
            latency_p95=latency.get("p95"),
            latency_p99=latency.get("p99"),
            latency_avg=latency.get("avg"),
            cache_hits=cache.get("hits"),
            cache_misses=cache.get("misses"),
        )

    @staticmethod
    def _parse_health_response(data: dict) -> HealthStatus:
        return HealthStatus(
            healthy=data.get("healthy", False),
            version=data.get("version"),
            uptime=data.get("uptime"),
        )

    @staticmethod
    def _parse_plugins_response(data: dict) -> PluginListResponse:
        return PluginListResponse(
            plugins=tuple(
                PluginInfo(
                    id=p["id"],
                    name=p["name"],
                    type=p["type"],
                    version=p["version"],
                    state=p["state"],
                    uptime=p.get("uptime"),
                    last_error=p.get("lastError"),
                )
                for p in data.get("plugins", [])
            ),
            total=data.get("total", 0),
            sdk_version=data.get("sdkVersion", ""),
        )

    @staticmethod
    def _parse_tenants_response(data: dict) -> TenantListResponse:
        return TenantListResponse(
            tenants=tuple(
                TenantInfo(
                    id=t["id"],
                    name=t["name"],
                    enabled=t.get("enabled", True),
                    providers=tuple(t.get("providers", [])) if t.get("providers") else None,
                    rate_limit=t.get("rateLimit"),
                )
                for t in data.get("tenants", [])
            ),
            total=data.get("total", 0),
        )

    @staticmethod
    def _parse_audit_response(data: dict) -> AuditListResponse:
        return AuditListResponse(
            entries=tuple(
                AuditEntry(
                    timestamp=e["timestamp"],
                    type=e["type"],
                    actor=e["actor"],
                    action=e["action"],
                    resource=e["resource"],
                    result=e["result"],
                )
                for e in data.get("entries", [])
            ),
            total=data.get("total", 0),
        )


class AsyncAIGatewayClient:
    """Async AIGateway client using httpx.AsyncClient."""

    def __init__(self, options: AIGatewayClientOptions) -> None:
        self._base_url = options.base_url.rstrip("/")
        self._api_key = options.api_key
        self._timeout = options.timeout
        self._max_retries = options.max_retries

    def _headers(self) -> dict[str, str]:
        headers = {"content-type": "application/json"}
        if self._api_key:
            headers["authorization"] = f"Bearer {self._api_key}"
        return headers

    async def chat_complete(self, request: ChatCompleteRequest) -> ChatCompleteResponse:
        body = {
            "model": request.model,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            "stream": False,
        }
        if request.max_tokens is not None:
            body["max_tokens"] = request.max_tokens
        if request.temperature is not None:
            body["temperature"] = request.temperature

        return await self._request("POST", "/v1/chat/completions", body, _parse_chat_response)

    async def chat_stream(self, request: ChatCompleteRequest) -> AsyncIterator[StreamChunk]:
        body = {
            "model": request.model,
            "messages": [{"role": m.role, "content": m.content} for m in request.messages],
            "stream": True,
        }

        async with httpx.AsyncClient(timeout=self._timeout) as client:
            async with client.stream(
                "POST",
                f"{self._base_url}/v1/chat/completions",
                headers=self._headers(),
                json=body,
            ) as response:
                if response.status_code >= 400:
                    data = await response.aread()
                    raise GatewayError(
                        status=response.status_code,
                        message=str(data),
                    )

                async for line in response.aiter_lines():
                    if line.startswith("data: "):
                        data_str = line[6:].strip()
                        if data_str == "[DONE]":
                            return
                        try:
                            data = json.loads(data_str)
                            yield StreamChunk(
                                id=data["id"],
                                object=data["object"],
                                created=data["created"],
                                model=data["model"],
                                choices=tuple(
                                    StreamChoice(
                                        index=c["index"],
                                        delta=c.get("delta", {}),
                                        finish_reason=c.get("finish_reason"),
                                    )
                                    for c in data["choices"]
                                ),
                            )
                        except (json.JSONDecodeError, KeyError):
                            continue

    async def embeddings(self, request: EmbeddingRequest) -> EmbeddingResponse:
        body = {"model": request.model, "input": request.input}
        return await self._request("POST", "/v1/embeddings", body, AIGatewayClient._parse_embedding_response)

    async def models(self) -> ModelListResponse:
        return await self._request("GET", "/v1/models", None, AIGatewayClient._parse_models_response)

    async def _request(self, method: str, path: str, body: Optional[dict], parser):
        last_error: Optional[GatewayError] = None

        for attempt in range(self._max_retries + 1):
            try:
                async with httpx.AsyncClient(timeout=self._timeout) as client:
                    response = await client.request(
                        method,
                        f"{self._base_url}{path}",
                        headers=self._headers(),
                        json=body,
                    )

                    if response.status_code == 429:
                        retry_after = response.headers.get("retry-after")
                        delay = int(retry_after) if retry_after else min(1000 * (2 ** attempt), 30000)
                        import asyncio
                        await asyncio.sleep(delay / 1000)
                        continue

                    if response.status_code >= 400:
                        data = response.json() if response.headers.get("content-type", "").startswith("application/json") else {}
                        raise GatewayError(
                            status=response.status_code,
                            message=data.get("message", response.text),
                            code=data.get("code"),
                        )

                    return parser(response.json())

            except GatewayError as e:
                last_error = e
                if e.status >= 500 and attempt < self._max_retries:
                    import asyncio
                    await asyncio.sleep(min(1000 * (2 ** attempt), 30000) / 1000)
                    continue
                raise

        raise last_error or GatewayError(status=0, message="Max retries exceeded")
