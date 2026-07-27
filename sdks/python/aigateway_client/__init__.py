"""First-party Python SDK for AIGateway."""

from aigateway_client.client import AIGatewayClient, AsyncAIGatewayClient
from aigateway_client.types import (
    AIGatewayClientOptions,
    ChatMessage,
    ChatCompleteRequest,
    ChatCompleteResponse,
    ChatChoice,
    Usage,
    EmbeddingRequest,
    EmbeddingResponse,
    EmbeddingData,
    ModelInfo,
    ModelListResponse,
    StreamChunk,
    StreamChoice,
    GatewayError,
)

__all__ = [
    "AIGatewayClient",
    "AsyncAIGatewayClient",
    "AIGatewayClientOptions",
    "ChatMessage",
    "ChatCompleteRequest",
    "ChatCompleteResponse",
    "ChatChoice",
    "Usage",
    "EmbeddingRequest",
    "EmbeddingResponse",
    "EmbeddingData",
    "ModelInfo",
    "ModelListResponse",
    "StreamChunk",
    "StreamChoice",
    "GatewayError",
]

__version__ = "1.0.0"
