package com.saferoam.app.feature.journey

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SosDeliveryMessagesTest {

    @Test
    fun `delivered state confirms delivery and keeps Call 112 visible`() {
        val msg = SosDeliveryMessages.format("delivered")
        assertFalse(msg.isError)
        assertTrue(msg.isTerminal)
        assertTrue(msg.text.contains("Delivered to trusted contact(s)."))
        assertTrue(msg.text.contains("Call 112"))
    }

    @Test
    fun `sent state does not claim delivered and keeps Call 112 visible`() {
        val msg = SosDeliveryMessages.format("sent")
        assertFalse(msg.isError)
        assertFalse(msg.isTerminal)
        assertTrue(msg.text.contains("Sent to provider"))
        assertFalse(msg.text.contains("Delivered to trusted"))
        assertTrue(msg.text.contains("Call 112"))
    }

    @Test
    fun `no_contacts state states nobody was notified and keeps Call 112 visible`() {
        val msg = SosDeliveryMessages.format("no_contacts")
        assertTrue(msg.isError)
        assertTrue(msg.isTerminal)
        assertTrue(msg.text.contains("nobody was notified"))
        assertTrue(msg.text.contains("Call 112"))
    }

    @Test
    fun `failed and offline states show Not sent Call 112`() {
        val failed = SosDeliveryMessages.format("failed")
        assertTrue(failed.isError)
        assertTrue(failed.isTerminal)
        assertEquals("Not sent. Call 112.", failed.text)

        val offline = SosDeliveryMessages.offline()
        assertTrue(offline.isError)
        assertTrue(offline.isTerminal)
        assertEquals("Not sent. Call 112.", offline.text)
    }

    @Test
    fun `queued retrying and not_dispatched states show Saved to retry and keep polling`() {
        for (status in listOf("queued", "retrying", "not_dispatched", null)) {
            val msg = SosDeliveryMessages.format(status)
            assertTrue(msg.isError)
            assertFalse(msg.isTerminal)
            assertTrue(msg.text.contains("Saved to retry. Not sent yet. Call 112."))
        }
    }

    @Test
    fun `no status message reveals duress or covert state`() {
        for (status in listOf("delivered", "sent", "no_contacts", "failed", "not_dispatched", "retrying")) {
            val text = SosDeliveryMessages.format(status).text.lowercase()
            assertFalse(text.contains("duress"))
            assertFalse(text.contains("covert"))
        }
    }

    @Test
    fun `polling delay slows down and caps at 30s and unknown status keeps Call 112`() {
        assertEquals(2_000L, SosDeliveryMessages.nextPollDelayMs(0))
        assertEquals(4_000L, SosDeliveryMessages.nextPollDelayMs(1))
        assertEquals(8_000L, SosDeliveryMessages.nextPollDelayMs(2))
        assertEquals(15_000L, SosDeliveryMessages.nextPollDelayMs(3))
        assertEquals(30_000L, SosDeliveryMessages.nextPollDelayMs(4))
        assertEquals(30_000L, SosDeliveryMessages.nextPollDelayMs(99))

        val unknown = SosDeliveryMessages.unknown()
        assertTrue(unknown.isError)
        assertTrue(unknown.text.contains("Delivery status unknown"))
        assertTrue(unknown.text.lowercase().contains("call 112"))
    }
}
