package com.saferoam.app.core.permission

enum class PermissionStatus {
    GRANTED,
    DENIED,
    PERMANENTLY_DENIED,
    NOT_DETERMINED,
    LIMITED
}

data class PermissionState(
    val permission: AppPermission,
    val status: PermissionStatus,
    val shouldShowRationale: Boolean = false
) {
    val isGranted: Boolean get() = status == PermissionStatus.GRANTED || status == PermissionStatus.LIMITED
}
