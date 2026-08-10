package com.saferoam.app.core.navigation

sealed class Screen(val route: String) {
    object Splash : Screen("splash")
    object Onboarding : Screen("onboarding")
    object PermissionOnboarding : Screen("permission_onboarding")
    
    // Auth Routes
    object Login : Screen("login")
    object Register : Screen("register")
    object Otp : Screen("otp?phone={phone}") {
        fun createRoute(phone: String) = "otp?phone=$phone"
    }
    object ForgotPassword : Screen("forgot_password")
    object ResetPassword : Screen("reset_password?token={token}") {
        fun createRoute(token: String) = "reset_password?token=$token"
    }

    // Dashboard & Modules Routes
    object Home : Screen("home")
    object Contacts : Screen("contacts")
    object StartJourney : Screen("start_journey")
    object ActiveJourney : Screen("active_journey?id={id}") {
        fun createRoute(id: String) = "active_journey?id=$id"
    }
    object SosDashboard : Screen("sos_dashboard")
    object CreateCheckin : Screen("create_checkin")
    object EvidenceJournal : Screen("evidence_journal")
    object SafetyMap : Screen("safety_map")

    // Profile & Settings Routes
    object Profile : Screen("profile")
    object SecuritySettings : Screen("security_settings")
    object PrivacySettings : Screen("privacy_settings")
    object NotificationSettings : Screen("notification_settings")
    object HelpSupport : Screen("help_support")
    object About : Screen("about")
    object PersonalInformation : Screen("personal_information")
    object DuressPasswordSetup : Screen("duress_password_setup")
    object ChangePassword : Screen("change_password")
    object AppPermissions : Screen("app_permissions")
    object PrivacyPolicy : Screen("privacy_policy")
    object TermsOfService : Screen("terms_of_service")

    // New Contacts Routes
    object EditContact : Screen("edit_contact?id={id}") {
        fun createRoute(id: String) = "edit_contact?id=$id"
    }
    object ContactDetails : Screen("contact_details?id={id}") {
        fun createRoute(id: String) = "contact_details?id=$id"
    }
    object EscalationPriority : Screen("escalation_priority")

    // New Journey Routes
    object JourneyRoutePreview : Screen("journey_route_preview?originAddress={originAddress}&destAddress={destAddress}&transportMode={transportMode}&originLat={originLat}&originLng={originLng}&destLat={destLat}&destLng={destLng}") {
        fun createRoute(
            originAddress: String,
            destAddress: String,
            transportMode: String,
            originLat: Double,
            originLng: Double,
            destLat: Double,
            destLng: Double
        ) = "journey_route_preview?originAddress=$originAddress&destAddress=$destAddress&transportMode=$transportMode&originLat=$originLat&originLng=$originLng&destLat=$destLat&destLng=$destLng"
    }
    object ShareJourney : Screen("share_journey?id={id}") {
        fun createRoute(id: String) = "share_journey?id=$id"
    }
    object JourneyCompleted : Screen("journey_completed?id={id}") {
        fun createRoute(id: String) = "journey_completed?id=$id"
    }
    object JourneyCompletedTrusted : Screen("journey_completed_trusted?userName={userName}") {
        fun createRoute(userName: String) = "journey_completed_trusted?userName=$userName"
    }
    object JourneyDetails : Screen("journey_details?id={id}") {
        fun createRoute(id: String) = "journey_details?id=$id"
    }
    object JourneyHistory : Screen("journey_history")
    object JourneyAlertWarning : Screen("journey_alert_warning?id={id}") {
        fun createRoute(id: String) = "journey_alert_warning?id=$id"
    }
    object SosConfirmation : Screen("sos_confirmation?id={id}") {
        fun createRoute(id: String) = "sos_confirmation?id=$id"
    }
    object ActiveEmergency : Screen("active_emergency?id={id}") {
        fun createRoute(id: String) = "active_emergency?id=$id"
    }
    object EmergencyAlert : Screen("emergency_alert?id={id}") {
        fun createRoute(id: String) = "emergency_alert?id=$id"
    }

    // New Check-In Routes
    object CheckinList : Screen("checkin_list")
    object CheckinDetails : Screen("checkin_details")
    object MissedCheckinAlert : Screen("missed_checkin_alert?id={id}") {
        fun createRoute(id: String) = "missed_checkin_alert?id=$id"
    }

    // New Zones Routes
    object ReportIncident : Screen("report_incident?lat={lat}&lng={lng}") {
        fun createRoute(lat: Double, lng: Double) = "report_incident?lat=$lat&lng=$lng"
    }
    object ReportDetails : Screen("report_details?id={id}") {
        fun createRoute(id: String) = "report_details?id=$id"
    }

    // New Fake Call Routes
    object FakeCallSetup : Screen("fake_call_setup")
    object IncomingFakeCall : Screen("incoming_fake_call?callerName={callerName}") {
        fun createRoute(callerName: String) = "incoming_fake_call?callerName=$callerName"
    }

    // New Alerts & Tracking Routes
    object AlertCenter : Screen("alert_center")
    object AlertDetails : Screen("alert_details?id={id}") {
        fun createRoute(id: String) = "alert_details?id=$id"
    }
    object EmergencyAlertTrusted : Screen("emergency_alert_trusted?id={id}") {
        fun createRoute(id: String) = "emergency_alert_trusted?id=$id"
    }
    object LiveTrackingTrusted : Screen("live_tracking_trusted?token={token}") {
        fun createRoute(token: String) = "live_tracking_trusted?token=$token"
    }
    object PublicTrackingLink : Screen("public_tracking_link")

    // New Custom Routes
    object SafeZones : Screen("safe_zones_mgmt")
    object NearbyServices : Screen("nearby_services_mgmt")
    object AppSettings : Screen("app_settings_mgmt")
}
