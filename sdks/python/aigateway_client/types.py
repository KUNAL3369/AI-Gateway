"""Public types for the AIGateway Python SDK."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class AIGatewayClientOptions:
    base_url: str
    api_key: Optional[str] = None
    timeout: float = 30.0
    max_retries: int = 3


@dataclass(frozen=True)
class ChatMessage:
    role: str  # "system" | "user" | "assistant"
    content: str


@dataclass(frozen=True)
class ChatCompleteRequest:
    model: str
    messages: tuple[ChatMessage, ...]
    max_tokens: Optional[int] = None
    temperature: Optional[float] = None
    stream: bool = False


@dataclass(frozen=True)
class ChatChoice:
    index: int
    message: ChatMessage
    finish_reason: Optional[str] = None


@dataclass(frozen=True)
class Usage:
    prompt_tokens: int
    completion_tokens: int
    total_tokens: int


@dataclass(frozen=True)
class ChatCompleteResponse:
    id: str
    object: str
    created: int
    model: str
    choices: tuple[ChatChoice, ...]
    usage: Usage


@dataclass(frozen=True)
class EmbeddingData:
    object: str
    embedding: tuple[float, ...]
    index: int


@dataclass(frozen=True)
class EmbeddingRequest:
    model: str
    input: str | tuple[str, ...]


@dataclass(frozen=True)
class EmbeddingResponse:
    object: str
    data: tuple[EmbeddingData, ...]
    model: str
    usage: Usage


@dataclass(frozen=True)
class ModelInfo:
    id: str
    object: str
    created_by: str
    owned_by: str


@dataclass(frozen=True)
class ModelListResponse:
    object: str
    data: tuple[ModelInfo, ...]


@dataclass(frozen=True)
class StreamChoice:
    index: int
    delta: dict[str, str]
    finish_reason: Optional[str] = None


@dataclass(frozen=True)
class StreamChunk:
    id: str
    object: str
    created: int
    model: str
    choices: tuple[StreamChoice, ...]


@dataclass(frozen=True, slots=True)
class GatewayError(Exception):
    status: int
    message: str
    code: Optional[str] = None

    def __init__(self, status: int, message: str, code: Optional[str] = None):
        object.__setattr__(self, "status", status)
        object.__setattr__(self, "message", message)
        object.__setattr__(self, "code", code)
        super().__init__(message)


# ---------------------------------------------------------------------------
# Management API Types
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ProviderInfo:
    id: str
    name: str
    type: str
    enabled: bool
    base_url: Optional[str] = None
    models: Optional[tuple[str, ...]] = None


@dataclass(frozen=True)
class ProviderListResponse:
    providers: tuple[ProviderInfo, ...]
    total: int


@dataclass(frozen=True)
class AccountInfo:
    id: str
    provider_id: str
    enabled: bool
    status: Optional[str] = None


@dataclass(frozen=True)
class AccountListResponse:
    accounts: tuple[AccountInfo, ...]
    total: int


@dataclass(frozen=True)
class ApiKeyInfo:
    id: str
    name: str
    key_type: str
    enabled: bool
    created_at: Optional[str] = None


@dataclass(frozen=True)
class ApiKeyListResponse:
    keys: tuple[ApiKeyInfo, ...]
    total: int


@dataclass(frozen=True)
class ApiKeyCreateResponse:
    id: str
    key: str


@dataclass(frozen=True)
class ProviderMetrics:
    requests: int
    avg_latency: float
    error_rate: float


@dataclass(frozen=True)
class GatewayMetrics:
    requests_total: Optional[int] = None
    requests_success: Optional[int] = None
    requests_errors: Optional[int] = None
    latency_p50: Optional[float] = None
    latency_p95: Optional[float] = None
    latency_p99: Optional[float] = None
    latency_avg: Optional[float] = None
    cache_hits: Optional[int] = None
    cache_misses: Optional[int] = None


@dataclass(frozen=True)
class HealthStatus:
    healthy: bool
    version: Optional[str] = None
    uptime: Optional[str] = None


@dataclass(frozen=True)
class PluginInfo:
    id: str
    name: str
    type: str
    version: str
    state: str
    uptime: Optional[int] = None
    last_error: Optional[str] = None


@dataclass(frozen=True)
class PluginListResponse:
    plugins: tuple[PluginInfo, ...]
    total: int
    sdk_version: str


@dataclass(frozen=True)
class TenantInfo:
    id: str
    name: str
    enabled: bool
    providers: Optional[tuple[str, ...]] = None
    rate_limit: Optional[str] = None


@dataclass(frozen=True)
class TenantListResponse:
    tenants: tuple[TenantInfo, ...]
    total: int


@dataclass(frozen=True)
class AuditEntry:
    timestamp: str
    type: str
    actor: str
    action: str
    resource: str
    result: str


@dataclass(frozen=True)
class AuditListResponse:
    entries: tuple[AuditEntry, ...]
    total: int
