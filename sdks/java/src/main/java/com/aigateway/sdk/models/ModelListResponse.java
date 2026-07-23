package com.aigateway.sdk.models;

import java.util.List;

public record ModelListResponse(String object, List<ModelInfo> data) {
    public record ModelInfo(String id, String object, String ownedBy) {}
}
