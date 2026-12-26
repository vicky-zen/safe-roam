package com.saferoam.anomaly.repository.readmodel;

import com.saferoam.anomaly.entity.readmodel.SessionReadModel;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface SessionReadModelRepository extends JpaRepository<SessionReadModel, String> {

    List<SessionReadModel> findByStatus(String status);

    List<SessionReadModel> findByUserId(String userId);
}
