"""Comprehensive tests for AIGateway Python SDK."""

from __future__ import annotations

import json
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
import pytest

from aigateway_client.client import (
    AIGatewayClient,
    AsyncAIGatewayClient,
    _parse_chat_response,
)
from aigateway_client.types import (
    AIGatewayClientOptions,
    ChatCompleteRequest,
    ChatCompleteResponse,
    ChatMessage,
    EmbeddingRequest,
    EmbeddingResponse,
    GatewayError,
    ModelListResponse,
    StreamChunk,
    Usage,
)


# ---------------------------------------------------------------------------
# Fixtures
# ---------------------------------------------------------------------------

@pytest.fixture()
def options() -> AIGatewayClientOptions:
    return AIGatewayClientOptions(
        base_url="https://gateway.example.com/",
        api_key="test-key",
        timeout=10.0,
        max_retries=3,
    )


@pytest.fixture()
def client(options: AIGatewayClientOptions) -> AIGatewayClient:
    return AIGatewayClient(options)


@pytest.fixture()
def async_options() -> AIGatewayClientOptions:
    return AIGatewayClientOptions(
        base_url="https://gateway.example.com",
        api_key="async-key",
        timeout=15.0,
        max_retries=2,
    )


@pytest.fixture()
def async_client(async_options: AIGatewayClientOptions) -> AsyncAIGatewayClient:
    return AsyncAIGatewayClient(async_options)


@pytest.fixture()
def chat_request() -> ChatCompleteRequest:
    return ChatCompleteRequest(
        model="gpt-4",
        messages=(
            ChatMessage(role="system", content="You are helpful."),
            ChatMessage(role="user", content="Hello"),
        ),
    )


@pytest.fixture()
def embedding_request() -> EmbeddingRequest:
    return EmbeddingRequest(
        model="text-embedding-3-small",
        input="The quick brown fox",
    )


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _make_chat_response_data() -> dict[str, Any]:
    return {
        "id": "chatcmpl-abc123",
        "object": "chat.completion",
        "created": 1700000000,
        "model": "gpt-4",
        "choices": [
            {
                "index": 0,
                "message": {"role": "assistant", "content": "Hi there!"},
                "finish_reason": "stop",
            }
        ],
        "usage": {
            "prompt_tokens": 12,
            "completion_tokens": 8,
            "total_tokens": 20,
        },
    }


def _make_embedding_response_data() -> dict[str, Any]:
    return {
        "object": "list",
        "data": [
            {
                "object": "embedding",
                "embedding": [0.1, 0.2, 0.3],
                "index": 0,
            }
        ],
        "model": "text-embedding-3-small",
        "usage": {
            "prompt_tokens": 5,
            "completion_tokens": 0,
            "total_tokens": 5,
        },
    }


def _make_models_response_data() -> dict[str, Any]:
    return {
        "object": "list",
        "data": [
            {
                "id": "gpt-4",
                "object": "model",
                "created_by": "openai",
                "owned_by": "openai",
            },
            {
                "id": "claude-3",
                "object": "model",
                "created_by": "anthropic",
                "owned_by": "anthropic",
            },
        ],
    }


def _make_stream_response_data() -> dict[str, Any]:
    return {
        "id": "chatcmpl-stream1",
        "object": "chat.completion.chunk",
        "created": 1700000000,
        "model": "gpt-4",
        "choices": [
            {
                "index": 0,
                "delta": {"content": "Hello"},
                "finish_reason": None,
            }
        ],
    }


def _mock_response(status_code: int, json_data: Any = None, text: str = "", headers: dict | None = None) -> httpx.Response:
    """Create a mock httpx.Response."""
    response = MagicMock(spec=httpx.Response)
    response.status_code = status_code
    response.headers = headers or {"content-type": "application/json"}
    response.json.return_value = json_data or {}
    response.text = text
    return response


# ===========================================================================
# Tests: Constructor
# ===========================================================================

class TestConstructor:
    def test_constructor_strips_trailing_slash(self, options: AIGatewayClientOptions) -> None:
        # Arrange & Act
        c = AIGatewayClient(options)

        # Assert
        assert c._base_url == "https://gateway.example.com"

    def test_constructor_preserves_url_without_trailing_slash(self) -> None:
        # Arrange
        opts = AIGatewayClientOptions(base_url="https://api.example.com")

        # Act
        c = AIGatewayClient(opts)

        # Assert
        assert c._base_url == "https://api.example.com"

    def test_constructor_stores_timeout(self, options: AIGatewayClientOptions) -> None:
        # Arrange & Act
        c = AIGatewayClient(options)

        # Assert
        assert c._timeout == 10.0

    def test_constructor_stores_max_retries(self, options: AIGatewayClientOptions) -> None:
        # Arrange & Act
        c = AIGatewayClient(options)

        # Assert
        assert c._max_retries == 3


# ===========================================================================
# Tests: Headers
# ===========================================================================

class TestHeaders:
    def test_api_key_sent_in_header(self, client: AIGatewayClient) -> None:
        # Arrange & Act
        headers = client._headers()

        # Assert
        assert headers["authorization"] == "Bearer test-key"
        assert headers["content-type"] == "application/json"

    def test_no_auth_header_when_no_api_key(self) -> None:
        # Arrange
        opts = AIGatewayClientOptions(base_url="https://example.com")
        c = AIGatewayClient(opts)

        # Act
        headers = c._headers()

        # Assert
        assert "authorization" not in headers


# ===========================================================================
# Tests: Chat Complete (Sync)
# ===========================================================================

class TestChatComplete:
    @patch("aigateway_client.client.httpx.Client")
    def test_chat_complete_sends_correct_request(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        mock_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.chat_complete(chat_request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert result.id == "chatcmpl-abc123"
        assert result.model == "gpt-4"
        assert len(result.choices) == 1
        assert result.choices[0].message.content == "Hi there!"
        assert result.usage.total_tokens == 20

        # Verify the request was made correctly
        call_args = mock_instance.request.call_args
        assert call_args[0][0] == "POST"
        assert call_args[0][1] == "https://gateway.example.com/v1/chat/completions"
        body = call_args[1]["json"]
        assert body["model"] == "gpt-4"
        assert body["stream"] is False
        assert len(body["messages"]) == 2
        assert body["messages"][0]["role"] == "system"

    @patch("aigateway_client.client.httpx.Client")
    def test_chat_complete_with_options(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
    ) -> None:
        # Arrange
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(ChatMessage(role="user", content="Test"),),
            max_tokens=100,
            temperature=0.7,
        )
        mock_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        client.chat_complete(request)

        # Assert
        body = mock_instance.request.call_args[1]["json"]
        assert body["max_tokens"] == 100
        assert body["temperature"] == 0.7

    @patch("aigateway_client.client.httpx.Client")
    def test_chat_complete_omits_optional_fields_when_none(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        mock_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        client.chat_complete(chat_request)

        # Assert
        body = mock_instance.request.call_args[1]["json"]
        assert "max_tokens" not in body
        assert "temperature" not in body


# ===========================================================================
# Tests: Embeddings (Sync)
# ===========================================================================

class TestEmbeddings:
    @patch("aigateway_client.client.httpx.Client")
    def test_embeddings_sends_correct_request(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
        embedding_request: EmbeddingRequest,
    ) -> None:
        # Arrange
        mock_response = _mock_response(200, json_data=_make_embedding_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.embeddings(embedding_request)

        # Assert
        assert isinstance(result, EmbeddingResponse)
        assert result.object == "list"
        assert result.model == "text-embedding-3-small"
        assert len(result.data) == 1
        assert result.data[0].embedding == (0.1, 0.2, 0.3)

        call_args = mock_instance.request.call_args
        assert call_args[0][0] == "POST"
        assert call_args[0][1] == "https://gateway.example.com/v1/embeddings"
        body = call_args[1]["json"]
        assert body["model"] == "text-embedding-3-small"
        assert body["input"] == "The quick brown fox"


# ===========================================================================
# Tests: Models (Sync)
# ===========================================================================

class TestModels:
    @patch("aigateway_client.client.httpx.Client")
    def test_models_uses_get(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
    ) -> None:
        # Arrange
        mock_response = _mock_response(200, json_data=_make_models_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.models()

        # Assert
        assert isinstance(result, ModelListResponse)
        assert result.object == "list"
        assert len(result.data) == 2
        assert result.data[0].id == "gpt-4"
        assert result.data[1].id == "claude-3"

        call_args = mock_instance.request.call_args
        assert call_args[0][0] == "GET"
        assert call_args[0][1] == "https://gateway.example.com/v1/models"


# ===========================================================================
# Tests: Error Handling (Sync)
# ===========================================================================

class TestErrorHandling:
    @patch("aigateway_client.client.httpx.Client")
    def test_raises_on_400_error(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        mock_response = _mock_response(
            400,
            json_data={"message": "Bad request", "code": "invalid_model"},
        )
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act & Assert
        with pytest.raises(GatewayError) as exc_info:
            client.chat_complete(chat_request)
        assert exc_info.value.status == 400
        assert exc_info.value.message == "Bad request"
        assert exc_info.value.code == "invalid_model"

    @patch("aigateway_client.client.httpx.Client")
    def test_raises_on_401_unauthorized(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        mock_response = _mock_response(401, json_data={"message": "Unauthorized"})
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act & Assert
        with pytest.raises(GatewayError) as exc_info:
            client.chat_complete(chat_request)
        assert exc_info.value.status == 401

    @patch("aigateway_client.client.httpx.Client")
    def test_raises_on_404_not_found(
        self,
        mock_client_cls: MagicMock,
        client: AIGatewayClient,
    ) -> None:
        # Arrange
        mock_response = _mock_response(404, json_data={"message": "Not found"})
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act & Assert
        with pytest.raises(GatewayError) as exc_info:
            client.models()
        assert exc_info.value.status == 404


# ===========================================================================
# Tests: Retry Logic (Sync)
# ===========================================================================

class TestRetryLogic:
    @patch("aigateway_client.client.time.sleep")
    @patch("aigateway_client.client.httpx.Client")
    def test_retry_on_429(
        self,
        mock_client_cls: MagicMock,
        mock_sleep: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        rate_limit_response = _mock_response(429, headers={"retry-after": "1"})
        success_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.side_effect = [rate_limit_response, success_response]
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.chat_complete(chat_request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert mock_instance.request.call_count == 2
        mock_sleep.assert_called_once_with(1.0)

    @patch("aigateway_client.client.time.sleep")
    @patch("aigateway_client.client.httpx.Client")
    def test_retry_on_429_without_retry_after(
        self,
        mock_client_cls: MagicMock,
        mock_sleep: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        rate_limit_response = _mock_response(429, headers={})
        success_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.side_effect = [rate_limit_response, success_response]
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.chat_complete(chat_request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert mock_instance.request.call_count == 2
        # Exponential backoff: min(1000 * (2^0), 30000) / 1000 = 1.0
        mock_sleep.assert_called_once_with(1.0)

    @patch("aigateway_client.client.time.sleep")
    @patch("aigateway_client.client.httpx.Client")
    def test_retry_on_500(
        self,
        mock_client_cls: MagicMock,
        mock_sleep: MagicMock,
        client: AIGatewayClient,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        error_response = _mock_response(500, json_data={"message": "Internal error"})
        success_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.side_effect = [error_response, success_response]
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.chat_complete(chat_request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert mock_instance.request.call_count == 2
        mock_sleep.assert_called_once()

    @patch("aigateway_client.client.time.sleep")
    @patch("aigateway_client.client.httpx.Client")
    def test_raises_after_max_retries(
        self,
        mock_client_cls: MagicMock,
        mock_sleep: MagicMock,
    ) -> None:
        # Arrange
        opts = AIGatewayClientOptions(
            base_url="https://gateway.example.com",
            max_retries=2,
        )
        c = AIGatewayClient(opts)
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(ChatMessage(role="user", content="Hi"),),
        )

        error_response = _mock_response(500, json_data={"message": "Server error"})
        mock_instance = MagicMock()
        mock_instance.request.return_value = error_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act & Assert
        with pytest.raises(GatewayError) as exc_info:
            c.chat_complete(request)
        assert exc_info.value.status == 500
        # max_retries=2 means 3 attempts total (0, 1, 2)
        assert mock_instance.request.call_count == 3

    @patch("aigateway_client.client.time.sleep")
    @patch("aigateway_client.client.httpx.Client")
    def test_exponential_backoff_on_429(
        self,
        mock_client_cls: MagicMock,
        mock_sleep: MagicMock,
        chat_request: ChatCompleteRequest,
    ) -> None:
        # Arrange
        opts = AIGatewayClientOptions(
            base_url="https://gateway.example.com",
            max_retries=3,
        )
        c = AIGatewayClient(opts)

        rate_limit = _mock_response(429, headers={})
        success = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.side_effect = [rate_limit, rate_limit, rate_limit, success]
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        c.chat_complete(chat_request)

        # Assert
        calls = mock_sleep.call_args_list
        assert len(calls) == 3
        # 1s, 2s, 4s (exponential backoff)
        assert calls[0][0][0] == 1.0
        assert calls[1][0][0] == 2.0
        assert calls[2][0][0] == 4.0


# ===========================================================================
# Tests: Async Client
# ===========================================================================

class TestAsyncClient:
    @pytest.mark.asyncio
    @patch("aigateway_client.client.httpx.AsyncClient")
    async def test_async_chat_complete(
        self,
        mock_client_cls: AsyncMock,
        async_client: AsyncAIGatewayClient,
    ) -> None:
        # Arrange
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(ChatMessage(role="user", content="Hello"),),
        )
        mock_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = AsyncMock()
        mock_instance.request = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__.return_value = mock_instance

        # Act
        result = await async_client.chat_complete(request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert result.id == "chatcmpl-abc123"

    @pytest.mark.asyncio
    @patch("aigateway_client.client.httpx.AsyncClient")
    async def test_async_embeddings(
        self,
        mock_client_cls: AsyncMock,
        async_client: AsyncAIGatewayClient,
    ) -> None:
        # Arrange
        request = EmbeddingRequest(
            model="text-embedding-3-small",
            input="Hello world",
        )
        mock_response = _mock_response(200, json_data=_make_embedding_response_data())
        mock_instance = AsyncMock()
        mock_instance.request = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__.return_value = mock_instance

        # Act
        result = await async_client.embeddings(request)

        # Assert
        assert isinstance(result, EmbeddingResponse)
        assert result.model == "text-embedding-3-small"

    @pytest.mark.asyncio
    @patch("aigateway_client.client.httpx.AsyncClient")
    async def test_async_models(
        self,
        mock_client_cls: AsyncMock,
        async_client: AsyncAIGatewayClient,
    ) -> None:
        # Arrange
        mock_response = _mock_response(200, json_data=_make_models_response_data())
        mock_instance = AsyncMock()
        mock_instance.request = AsyncMock(return_value=mock_response)
        mock_client_cls.return_value.__aenter__.return_value = mock_instance

        # Act
        result = await async_client.models()

        # Assert
        assert isinstance(result, ModelListResponse)
        assert len(result.data) == 2

    @pytest.mark.asyncio
    async def test_chat_stream_yields_chunks(self, async_client: AsyncAIGatewayClient) -> None:
        # Arrange
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(ChatMessage(role="user", content="Hello"),),
        )

        # Build SSE lines
        chunk1 = _make_stream_response_data()
        chunk2 = {
            "id": "chatcmpl-stream1",
            "object": "chat.completion.chunk",
            "created": 1700000000,
            "model": "gpt-4",
            "choices": [
                {
                    "index": 0,
                    "delta": {"content": " world"},
                    "finish_reason": "stop",
                }
            ],
        }
        sse_lines = [
            f"data: {json.dumps(chunk1)}",
            f"data: {json.dumps(chunk2)}",
            "data: [DONE]",
        ]

        # Mock the async stream context manager
        mock_response = AsyncMock()
        mock_response.status_code = 200
        mock_response.aiter_lines.return_value = AsyncMock(__aiter__=lambda self: iter(sse_lines))

        mock_stream_ctx = AsyncMock()
        mock_stream_ctx.__aenter__.return_value = mock_response
        mock_stream_ctx.__aexit__.return_value = False

        mock_client_instance = AsyncMock()
        mock_client_instance.stream.return_value = mock_stream_ctx

        mock_client_cls = AsyncMock()
        mock_client_cls.return_value.__aenter__.return_value = mock_client_instance
        mock_client_cls.return_value.__aexit__.return_value = False

        # Patch the AsyncClient constructor
        with patch("aigateway_client.client.httpx.AsyncClient", mock_client_cls):
            # Act
            chunks = []
            async for chunk in async_client.chat_stream(request):
                chunks.append(chunk)

            # Assert
            assert len(chunks) == 2
            assert chunks[0].id == "chatcmpl-stream1"
            assert chunks[0].choices[0].delta == {"content": "Hello"}
            assert chunks[1].choices[0].delta == {"content": " world"}
            assert chunks[1].choices[0].finish_reason == "stop"


# ===========================================================================
# Tests: Response Parsing
# ===========================================================================

class TestResponseParsing:
    def test_parse_chat_response(self) -> None:
        # Arrange
        data = _make_chat_response_data()

        # Act
        result = _parse_chat_response(data)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert result.id == "chatcmpl-abc123"
        assert result.object == "chat.completion"
        assert result.created == 1700000000
        assert result.model == "gpt-4"
        assert len(result.choices) == 1
        choice = result.choices[0]
        assert choice.index == 0
        assert choice.message.role == "assistant"
        assert choice.message.content == "Hi there!"
        assert choice.finish_reason == "stop"
        assert isinstance(result.usage, Usage)
        assert result.usage.prompt_tokens == 12
        assert result.usage.completion_tokens == 8
        assert result.usage.total_tokens == 20

    def test_parse_embedding_response(self) -> None:
        # Arrange
        data = _make_embedding_response_data()

        # Act
        result = AIGatewayClient._parse_embedding_response(data)

        # Assert
        assert isinstance(result, EmbeddingResponse)
        assert result.object == "list"
        assert result.model == "text-embedding-3-small"
        assert len(result.data) == 1
        assert result.data[0].embedding == (0.1, 0.2, 0.3)
        assert result.data[0].index == 0

    def test_parse_models_response(self) -> None:
        # Arrange
        data = _make_models_response_data()

        # Act
        result = AIGatewayClient._parse_models_response(data)

        # Assert
        assert isinstance(result, ModelListResponse)
        assert result.object == "list"
        assert len(result.data) == 2
        assert result.data[0].id == "gpt-4"
        assert result.data[0].owned_by == "openai"
        assert result.data[1].id == "claude-3"

    def test_parse_models_response_handles_missing_optional_fields(self) -> None:
        # Arrange
        data = {
            "object": "list",
            "data": [
                {"id": "model-1", "object": "model"},
            ],
        }

        # Act
        result = AIGatewayClient._parse_models_response(data)

        # Assert
        assert result.data[0].created_by == ""
        assert result.data[0].owned_by == ""


# ===========================================================================
# Tests: Types (Frozen Dataclasses)
# ===========================================================================

class TestTypes:
    def test_client_options_is_frozen(self) -> None:
        # Arrange & Act
        opts = AIGatewayClientOptions(base_url="https://example.com")

        # Assert
        with pytest.raises(AttributeError):
            opts.base_url = "https://other.com"  # type: ignore[misc]

    def test_chat_message_is_frozen(self) -> None:
        # Arrange & Act
        msg = ChatMessage(role="user", content="Hi")

        # Assert
        with pytest.raises(AttributeError):
            msg.content = "Bye"  # type: ignore[misc]

    def test_gateway_error_is_exception(self) -> None:
        # Arrange & Act
        error = GatewayError(status=500, message="Server error", code="INTERNAL")

        # Assert
        assert isinstance(error, Exception)
        assert str(error) == "Server error"
        assert error.status == 500
        assert error.code == "INTERNAL"

    def test_gateway_error_without_code(self) -> None:
        # Arrange & Act
        error = GatewayError(status=404, message="Not found")

        # Assert
        assert error.code is None


# ===========================================================================
# Tests: Integration (Full Flow)
# ===========================================================================

class TestIntegration:
    @patch("aigateway_client.client.httpx.Client")
    def test_full_chat_flow(
        self,
        mock_client_cls: MagicMock,
    ) -> None:
        # Arrange
        client = AIGatewayClient(
            AIGatewayClientOptions(
                base_url="https://gateway.example.com",
                api_key="secret-key",
            )
        )
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(
                ChatMessage(role="system", content="You are a poet."),
                ChatMessage(role="user", content="Write a haiku."),
            ),
            max_tokens=50,
            temperature=0.9,
        )

        mock_response = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.return_value = mock_response
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        result = client.chat_complete(request)

        # Assert
        assert result.model == "gpt-4"
        assert result.choices[0].message.content == "Hi there!"

        # Verify all headers
        call_kwargs = mock_instance.request.call_args
        headers = call_kwargs[1]["headers"]
        assert headers["authorization"] == "Bearer secret-key"
        assert headers["content-type"] == "application/json"

    @patch("aigateway_client.client.httpx.Client")
    def test_full_error_then_retry_flow(
        self,
        mock_client_cls: MagicMock,
    ) -> None:
        # Arrange
        client = AIGatewayClient(
            AIGatewayClientOptions(
                base_url="https://gateway.example.com",
                max_retries=2,
            )
        )
        request = ChatCompleteRequest(
            model="gpt-4",
            messages=(ChatMessage(role="user", content="Hi"),),
        )

        error_resp = _mock_response(503, json_data={"message": "Service unavailable"})
        success_resp = _mock_response(200, json_data=_make_chat_response_data())
        mock_instance = MagicMock()
        mock_instance.request.side_effect = [error_resp, success_resp]
        mock_client_cls.return_value.__enter__.return_value = mock_instance

        # Act
        with patch("aigateway_client.client.time.sleep"):
            result = client.chat_complete(request)

        # Assert
        assert isinstance(result, ChatCompleteResponse)
        assert mock_instance.request.call_count == 2
