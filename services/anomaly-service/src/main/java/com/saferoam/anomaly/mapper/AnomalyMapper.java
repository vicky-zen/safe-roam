package com.saferoam.anomaly.mapper;

import com.saferoam.anomaly.dto.response.AnomalyDetailResponse;
import com.saferoam.anomaly.dto.response.AnomalyEventResponse;
import com.saferoam.anomaly.entity.AnomalyEvent;
import com.saferoam.anomaly.entity.AnomalyStatusHistory;
import org.mapstruct.Mapper;
import org.mapstruct.Mapping;

import java.util.List;

@Mapper(componentModel = "spring")
public interface AnomalyMapper {

    AnomalyEventResponse toResponse(AnomalyEvent event);

    @Mapping(target = "statusHistory", source = "history")
    AnomalyDetailResponse toDetailResponse(AnomalyEvent event, List<AnomalyStatusHistory> history);

    default AnomalyDetailResponse.StatusHistoryEntry toHistoryEntry(AnomalyStatusHistory h) {
        return new AnomalyDetailResponse.StatusHistoryEntry(
                h.getId(), h.getOldStatus(), h.getNewStatus(),
                h.getChangedBy(), h.getNotes(), h.getCreatedAt());
    }
}
