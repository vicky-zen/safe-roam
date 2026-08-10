package com.saferoam.anomaly.mapper;

import com.saferoam.anomaly.dto.request.WebhookCreateRequest;
import com.saferoam.anomaly.dto.response.WebhookResponse;
import com.saferoam.anomaly.entity.Webhook;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

@Mapper(componentModel = "spring")
public interface WebhookMapper {

    @Mapping(target = "id", ignore = true)
    @Mapping(target = "active", constant = "true")
    @Mapping(target = "createdAt", ignore = true)
    @Mapping(target = "updatedAt", ignore = true)
    Webhook toEntity(WebhookCreateRequest request);

    /** Secret is never returned in responses. */
    WebhookResponse toResponse(Webhook webhook);
}
