# syntax=docker/dockerfile:1.7

FROM eclipse-temurin:17-jdk-alpine AS builder

WORKDIR /build
RUN apk add --no-cache maven

COPY services/anomaly-service/pom.xml ./pom.xml
RUN mvn dependency:go-offline -q

COPY services/anomaly-service/src ./src
RUN mvn package -DskipTests -q

FROM eclipse-temurin:17-jre-alpine AS runtime

LABEL org.opencontainers.image.title="SafeRoam Anomaly Service"
LABEL org.opencontainers.image.description="Private deterministic anomaly evaluation service"

RUN addgroup -S anomaly && adduser -S anomaly -G anomaly

WORKDIR /app
COPY --from=builder --chown=anomaly:anomaly /build/target/anomaly-service-*.jar ./app.jar

ENV JAVA_OPTS="-XX:+UseContainerSupport -XX:MaxRAMPercentage=75.0 -XX:InitialRAMPercentage=25.0 -XX:+UseG1GC -Dfile.encoding=UTF-8 -Djava.security.egd=file:/dev/./urandom"

USER anomaly
EXPOSE 8081

HEALTHCHECK --interval=15s --timeout=5s --start-period=45s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8081/health/readiness >/dev/null || exit 1

ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar app.jar"]
