# Android and Play release checklist

- Target/compile API 36, minimum API 24; test API 24 and API 36 emulators plus physical screen-off, process-death, reboot, low-battery, intermittent-network, FCM-rotation, and shake false-positive scenarios.
- Generate a signed AAB using only `SAFEROAM_KEYSTORE_PATH`, `SAFEROAM_KEYSTORE_PASSWORD`, `SAFEROAM_KEY_ALIAS`, and `SAFEROAM_KEY_PASSWORD`; keep Play App Signing enabled and back up the upload key separately.
- Verify the artifact with `jarsigner -verify -verbose -certs app-release.aab`. A local bundle produced without all four signing variables is intentionally unsigned and must never be uploaded.
- Complete the Play Data Safety form for account, contacts, precise/background location, evidence media/text, device identifiers, diagnostics, and safety communications. State encryption in transit/at rest, retention, deletion, and sharing accurately.
- Show the prominent background-location disclosure before the runtime prompt. Explain that tracking supports an active safety journey, may continue when the app is closed, and can be stopped by ending the journey.
- Submit the background-location permission declaration, privacy-policy URL, test account, and a reviewer video showing disclosure, permission flow, active journey, persistent foreground notification, stopping tracking, SOS/contact delivery, and manual `ACTION_DIAL` to 112.
- Confirm `SEND_SMS`, `RECEIVE_SMS`, and direct-call permissions are absent; the server sends SMS and the user always initiates 112.
- Supply India-first store listing, screenshots, support contact, account-deletion instructions, content rating, and release notes. Run Play pre-launch report and accessibility checks before production rollout.

## Privacy-policy minimum content

Identify the controller and support contact; purposes and legal bases; collected location/contact/evidence/device data; Firebase, Twilio, hosting, database, and object-storage processors; India-first operation and cross-border transfers; retention/deletion periods; access/correction/deletion process; child-safety position; incident contact; background-location behavior; PWA limitations; and the explicit statement that SafeRoam does not automatically call 112 or guarantee emergency response.
