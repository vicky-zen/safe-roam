package com.saferoam.anomaly.entity.readonly;

import jakarta.persistence.*;
import lombok.Getter;
import org.hibernate.annotations.Immutable;

import java.time.Instant;

/**
 * Read-only JPA projection of the Node.js `users` table.
 *
 * IMPORTANT: This entity is mapped to the EXISTING Node.js table.
 * - No DDL is ever generated for this class.
 * - All access is read-only via a dedicated EntityManager.
 * - Only the fields needed by the anomaly engine are mapped.
 */
@Entity
@Immutable
@Table(name = "users")
@Getter
public class UserProjection {

    @Id
    @Column(name = "id", updatable = false, nullable = false, columnDefinition = "uuid")
    private String id;

    @Column(name = "name", length = 100)
    private String name;

    @Column(name = "email", length = 255)
    private String email;

    @Column(name = "phone", length = 20)
    private String phone;

    @Column(name = "is_suspended")
    private boolean isSuspended;

    @Column(name = "fcm_token", columnDefinition = "TEXT")
    private String fcmToken;

    @Column(name = "last_active_at")
    private Instant lastActiveAt;

    @Column(name = "created_at")
    private Instant createdAt;

    protected UserProjection() {}
}
