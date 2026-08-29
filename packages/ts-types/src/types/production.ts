export type AlertQueueStatus =
  | 'pending'
  | 'processing'
  | 'retrying'
  | 'delivered'
  | 'dead_letter'
  | 'cancelled';

export type DeliveryChannel = 'fcm' | 'sms' | 'email' | 'socket';

export interface ClientCapabilities {
  platform: 'web' | 'ios_pwa' | 'android';
  continuousLocation: boolean;
  batteryApi: boolean;
  motionApi: boolean;
  notifications: boolean;
}

export interface EncryptedLocationEnvelope {
  version: 1;
  algorithm: 'aes-256-gcm';
  keyId: string;
  ciphertext: string;
  iv: string;
  authTag: string;
}

export interface TrackingGrant {
  sessionId: string;
  expiresAt: string;
  firebaseCustomToken: string;
}

export type EscalationState =
  | 'queued'
  | 'notifying_priority_1'
  | 'notifying_priority_2'
  | 'notifying_priority_3'
  | 'notifying_all'
  | 'acknowledged'
  | 'manual_handoff_requested'
  | 'manual_handoff_confirmed'
  | 'cancelled';

export interface ManualEmergencyHandoff {
  alertId: string;
  state: 'manual_handoff_requested' | 'manual_handoff_confirmed';
  emergencyNumber: '112';
  requestedAt: string;
  confirmedAt?: string;
}
