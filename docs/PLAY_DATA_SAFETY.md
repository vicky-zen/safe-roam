# Google Play Data Safety declaration worksheet

This worksheet is an operator aid, not a submission made to Google Play. Re-check it against the exact production configuration, SDK inventory, privacy policy, and current Play Console questions before submitting.

| Data category | Collected | Shared | Purpose | Handling |
| --- | --- | --- | --- | --- |
| Name, email, phone | Yes | Service providers | Account management, authentication, safety communications | Encrypted in transit; access controlled |
| Trusted-contact details | Yes | SMS/email/push providers and the selected contact | Core safety escalation | User supplied; access controlled |
| Precise location | Yes, during location features and active journeys | Selected trusted contacts during an active event; infrastructure providers | Monitored journeys, anomaly detection, safety response | Background collection disclosed; encrypted in transit and at rest |
| App activity and journey events | Yes | Infrastructure/monitoring providers | Core functionality, reliability, fraud prevention | Retention controlled and access audited |
| Photos, audio, video, and text evidence | Optional, user initiated | Object-storage provider; only user-accessible signed downloads unless user shares them | Evidence journal | AES-256-GCM encrypted before durable storage |
| Device identifiers and push token | Yes | Firebase | Push delivery, security, device-session management | Token rotation and revocation supported |
| Diagnostics and security logs | Yes | Monitoring/hosting providers | Reliability, security, abuse prevention | Redacted structured logs; no credentials |
| Community unsafe-zone reports | Optional | Public readers, without reporter identity | Community safety map | Public projection separated from private reporter/audit data |

Operator confirmations before submission:

- Account deletion is available through a published in-app or web request path, and backup expiry is disclosed.
- Data is encrypted in transit; private coordinates and evidence are encrypted at rest.
- Users can request deletion, and any legal-retention exceptions are explained.
- Background precise location is marked as collected and the safety-journey purpose matches the prominent disclosure and reviewer video.
- SMS is sent by the server; the Android app does not request SMS permissions or claim to call emergency services automatically.
- Every included SDK and production processor is reflected in the final answers.
