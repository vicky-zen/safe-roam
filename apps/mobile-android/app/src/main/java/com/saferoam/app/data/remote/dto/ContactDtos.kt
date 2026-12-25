package com.saferoam.app.data.remote.dto

import kotlinx.serialization.Serializable

@Serializable
data class CreateContactRequest(
    @kotlinx.serialization.SerialName("contactName")
    val contactName: String,
    @kotlinx.serialization.SerialName("contactPhone")
    val contactPhone: String,
    @kotlinx.serialization.SerialName("contactEmail")
    val contactEmail: String? = null,
    @kotlinx.serialization.SerialName("notifyVia")
    val notifyVia: List<String> = listOf("sms"),
    @kotlinx.serialization.SerialName("priorityLevel")
    val priorityLevel: Int = 1,
    @kotlinx.serialization.SerialName("activeHoursStart")
    val activeHoursStart: String? = null,
    @kotlinx.serialization.SerialName("activeHoursEnd")
    val activeHoursEnd: String? = null
)

@Serializable
data class ContactResponse(
    @kotlinx.serialization.SerialName("id")
    val id: String,
    @kotlinx.serialization.SerialName("userId")
    val userId: String,
    @kotlinx.serialization.SerialName("contactName")
    val contactName: String,
    @kotlinx.serialization.SerialName("contactPhone")
    val contactPhone: String?,
    @kotlinx.serialization.SerialName("contactEmail")
    val contactEmail: String?,
    @kotlinx.serialization.SerialName("notifyVia")
    val notifyVia: List<String>,
    @kotlinx.serialization.SerialName("priorityLevel")
    val priorityLevel: Int,
    @kotlinx.serialization.SerialName("activeHoursStart")
    val activeHoursStart: String?,
    @kotlinx.serialization.SerialName("activeHoursEnd")
    val activeHoursEnd: String?,
    @kotlinx.serialization.SerialName("createdAt")
    val createdAt: String,
    @kotlinx.serialization.SerialName("updatedAt")
    val updatedAt: String
)

@Serializable
data class ReorderContactsRequest(
    @kotlinx.serialization.SerialName("orderedContactIds")
    val orderedIds: List<String>
)

@Serializable
data class ReorderContactsResponse(
    @kotlinx.serialization.SerialName("reordered")
    val reordered: Int
)
