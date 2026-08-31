package com.saferoam.anomaly.mapper;

import com.saferoam.anomaly.dto.request.RuleCreateRequest;
import com.saferoam.anomaly.dto.response.RuleResponse;
import com.saferoam.anomaly.entity.Rule;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;
import org.mapstruct.MappingTarget;
import org.mapstruct.NullValuePropertyMappingStrategy;

@Mapper(componentModel = "spring", nullValuePropertyMappingStrategy = NullValuePropertyMappingStrategy.IGNORE)
public interface RuleMapper {

    @Mapping(target = "id", ignore = true)
    @Mapping(target = "createdAt", ignore = true)
    @Mapping(target = "updatedAt", ignore = true)
    @Mapping(target = "enabled", ignore = true)
    @Mapping(target = "cooldownSeconds", source = "cooldownSeconds", defaultValue = "60")
    @Mapping(target = "priority", source = "priority", defaultValue = "100")
    Rule toEntity(RuleCreateRequest request);

    RuleResponse toResponse(Rule rule);

    @Mapping(target = "id", ignore = true)
    @Mapping(target = "createdAt", ignore = true)
    @Mapping(target = "updatedAt", ignore = true)
    @Mapping(target = "enabled", ignore = true)
    void updateEntity(RuleCreateRequest request, @MappingTarget Rule rule);
}
