/**
 * src/config/swagger.ts
 *
 * OpenAPI 3.0 API Specification for SafeRoam Backend.
 * Compiled as a TypeScript object to avoid relative path loading issues at runtime.
 */

export const swaggerDocument = {
  openapi: '3.0.0',
  info: {
    title: 'SafeRoam — API Specification',
    version: '1.0.0',
    description: 'SafeRoam API. Browser and Android authentication uses Secure, HttpOnly, SameSite=Strict RS256 JWT cookies; JWT values are never returned in response bodies.',
    contact: {
      name: 'SafeRoam Team',
      email: 'support@saferoam.com',
    },
  },
  servers: [
    {
      url: '/api/v1',
      description: 'Canonical API path',
    },
    {
      url: '/api',
      description: 'One-release compatibility alias (deprecated)',
    },
  ],
  security: [
    {
      userCookie: [],
    },
  ],
  components: {
    securitySchemes: {
      userCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'srf_at',
        description: 'Secure HttpOnly user access cookie set by login or refresh.',
      },
      adminCookie: {
        type: 'apiKey',
        in: 'cookie',
        name: 'srf_admin_at',
        description: 'Separate Secure HttpOnly admin access cookie.',
      },
    },
    schemas: {
      SuccessResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          error: { type: 'string', example: 'Invalid credentials or request data' },
        },
      },
      RegisterRequest: {
        type: 'object',
        required: ['name', 'email', 'phone', 'password'],
        properties: {
          name: { type: 'string', example: 'John Doe' },
          email: { type: 'string', format: 'email', example: 'john@example.com' },
          phone: { type: 'string', example: '+1234567890' },
          password: { type: 'string', format: 'password', example: 'SecurePassword123!' },
          duressPassword: { type: 'string', format: 'password', example: 'DuressPassword123!', description: 'Optional secondary password used to trigger safe-state duress mode on login' },
        },
      },
      LoginRequest: {
        type: 'object',
        required: ['email', 'password'],
        properties: {
          email: { type: 'string', format: 'email', example: 'john@example.com' },
          password: { type: 'string', format: 'password', example: 'SecurePassword123!' },
        },
      },
      LoginResponse: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: true },
          user: {
            type: 'object',
            properties: {
              id: { type: 'string', format: 'uuid', example: 'a1b2c3d4-e5f6-7a8b-9c0d-e1f2a3b4c5d6' },
              name: { type: 'string', example: 'John Doe' },
              email: { type: 'string', example: 'john@example.com' },
              phone: { type: 'string', example: '+1234567890' },
            },
          },
        },
      },
      Contact: {
        type: 'object',
        properties: {
          id: { type: 'string', format: 'uuid', example: 'contact-uuid-1234' },
          contactName: { type: 'string', example: 'Jane Doe' },
          contactPhone: { type: 'string', example: '+1987654321' },
          contactEmail: { type: 'string', example: 'jane@example.com' },
          notifyVia: { type: 'string', example: 'fcm,sms' },
          priorityLevel: { type: 'integer', minimum: 1, maximum: 5, example: 1 },
          activeHoursStart: { type: 'string', example: '08:00:00' },
          activeHoursEnd: { type: 'string', example: '22:00:00' },
        },
      },
      CreateContactRequest: {
        type: 'object',
        required: ['contactName'],
        properties: {
          contactName: { type: 'string', example: 'Jane Doe' },
          contactPhone: { type: 'string', example: '+1987654321' },
          contactEmail: { type: 'string', example: 'jane@example.com' },
          notifyVia: { type: 'string', example: 'fcm,sms' },
          priorityLevel: { type: 'integer', example: 1 },
          activeHoursStart: { type: 'string', example: '08:00:00' },
          activeHoursEnd: { type: 'string', example: '22:00:00' },
        },
      },
      StartSessionRequest: {
        type: 'object',
        required: ['originLat', 'originLng', 'destLat', 'destLng'],
        properties: {
          originLat: { type: 'number', example: 37.7749 },
          originLng: { type: 'number', example: -122.4194 },
          originAddress: { type: 'string', example: 'San Francisco, CA' },
          destLat: { type: 'number', example: 37.7891 },
          destLng: { type: 'number', example: -122.4014 },
          destAddress: { type: 'string', example: 'Union Square' },
          transportMode: { type: 'string', enum: ['walk', 'car', 'bike', 'transit'], example: 'walk' },
          expectedDurationS: { type: 'integer', example: 900 },
          distanceMeters: { type: 'integer', example: 1500 },
          routePolyline: { type: 'string', example: '_p~iF~ps|U_c...' },
        },
      },
      PingRequest: {
        type: 'object',
        required: ['lat', 'lng'],
        properties: {
          lat: { type: 'number', example: 37.7801 },
          lng: { type: 'number', example: -122.4121 },
          speed: { type: 'number', example: 1.4 },
          accuracy: { type: 'number', example: 5.0 },
          heading: { type: 'number', example: 180.0 },
        },
      },
      ReportZoneRequest: {
        type: 'object',
        required: ['lat', 'lng', 'title'],
        properties: {
          lat: { type: 'number', example: 37.775 },
          lng: { type: 'number', example: -122.418 },
          radiusMeters: { type: 'integer', example: 100 },
          title: { type: 'string', example: 'Low Lighting Anomaly' },
          description: { type: 'string', example: 'Streetlights are broken on this block.' },
          category: { type: 'string', enum: ['theft', 'harassment', 'lighting', 'construction', 'other'], example: 'lighting' },
          isAnonymous: { type: 'boolean', example: true },
          incidentTime: { type: 'string', format: 'date-time', example: '2026-06-01T08:00:00Z' },
          photoUrl: { type: 'string', example: 'https://storage.saferoam.com/uploads/photo.jpg' },
        },
      },
      CreateCheckinRequest: {
        type: 'object',
        required: ['deadline'],
        properties: {
          deadline: { type: 'string', format: 'date-time', example: '2026-06-01T09:30:00Z' },
          message: { type: 'string', example: 'Checking in on my way home' },
          contactIds: { type: 'array', items: { type: 'string', format: 'uuid' }, example: ['uuid-1', 'uuid-2'] },
        },
      },
      CreateEvidenceRequest: {
        type: 'object',
        required: ['type'],
        properties: {
          type: { type: 'string', enum: ['note', 'audio', 'video', 'photo'], example: 'note' },
          title: { type: 'string', example: 'Note Entry' },
          content: { type: 'string', example: 'Suspect followed me from the station' },
          sessionId: { type: 'string', format: 'uuid', example: 'session-uuid-123' },
        },
      },
    },
  },
  paths: {
    '/health': {
      get: {
        summary: 'Get API service health status',
        tags: ['System'],
        security: [],
        responses: {
          '200': {
            description: 'Database and server are healthy',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    status: { type: 'string', example: 'healthy' },
                    timestamp: { type: 'string', example: '2026-06-01T08:35:55Z' },
                    environment: { type: 'string', example: 'development' },
                    services: {
                      type: 'object',
                      properties: {
                        database: { type: 'string', example: 'connected' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/auth/register': {
      post: {
        summary: 'Register a new user profile',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/RegisterRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'User registered successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    userId: { type: 'string', format: 'uuid' },
                  },
                },
              },
            },
          },
          '400': { description: 'Bad request or validation error' },
        },
      },
    },
    '/auth/login': {
      post: {
        summary: 'Authenticate and establish secure cookies',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/LoginRequest' },
            },
          },
        },
        responses: {
          '200': {
            description: 'Successful login. Access and refresh credentials are set only as Secure HttpOnly cookies.',
            headers: {
              'Set-Cookie': {
                schema: { type: 'string', example: 'srf_at=redacted; Path=/; HttpOnly; SameSite=Strict; Secure' },
              },
            },
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/LoginResponse' },
              },
            },
          },
          '401': { description: 'Invalid login details' },
        },
      },
    },
    '/auth/refresh': {
      post: {
        summary: 'Rotate secure access and refresh cookies',
        tags: ['Authentication'],
        security: [],
        responses: {
          '200': {
            description: 'Cookies rotated successfully; no JWT value is returned.',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    data: { $ref: '#/components/schemas/LoginResponse' },
                  },
                },
              },
            },
          },
          '401': { description: 'Invalid or expired refresh token' },
        },
      },
    },
    '/auth/logout': {
      post: {
        summary: 'Revoke the active refresh token and clear the auth cookie',
        tags: ['Authentication'],
        security: [],
        responses: {
          '200': { description: 'Logged out successfully' },
        },
      },
    },
    '/auth/logout-all': {
      post: {
        summary: 'Revoke all active refresh sessions for the current user',
        tags: ['Authentication'],
        responses: {
          '200': { description: 'Logged out of all sessions successfully' },
        },
      },
    },
    '/auth/send-otp': {
      post: {
        summary: 'Request an OTP verification SMS code',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['phone'],
                properties: {
                  phone: { type: 'string', example: '+1234567890' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'OTP sent successfully' },
        },
      },
    },
    '/auth/verify-otp': {
      post: {
        summary: 'Verify an OTP SMS code to validate telephone',
        tags: ['Authentication'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['phone', 'code'],
                properties: {
                  phone: { type: 'string', example: '+1234567890' },
                  code: { type: 'string', example: '123456' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'OTP verified successfully' },
        },
      },
    },
    '/auth/duress-password': {
      put: {
        summary: 'Create or update duress password',
        tags: ['Authentication'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['duressPassword'],
                properties: {
                  duressPassword: { type: 'string', example: 'DuressPassword123!' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Duress password updated successfully' },
        },
      },
      delete: {
        summary: 'Delete duress password protection',
        tags: ['Authentication'],
        responses: {
          '200': { description: 'Duress password removed successfully' },
        },
      },
    },
    '/contacts': {
      get: {
        summary: 'Retrieve all trusted contacts',
        tags: ['Trusted Contacts'],
        responses: {
          '200': {
            description: 'List of trusted contacts',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    contacts: { type: 'array', items: { $ref: '#/components/schemas/Contact' } },
                  },
                },
              },
            },
          },
        },
      },
      post: {
        summary: 'Create a new trusted contact entry',
        tags: ['Trusted Contacts'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateContactRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Contact created',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    contact: { $ref: '#/components/schemas/Contact' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/contacts/priority': {
      put: {
        summary: 'Reorder contact priorities in bulk',
        tags: ['Trusted Contacts'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['priorities'],
                properties: {
                  priorities: {
                    type: 'array',
                    items: {
                      type: 'object',
                      required: ['id', 'priorityLevel'],
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        priorityLevel: { type: 'integer', minimum: 1, maximum: 5 },
                      },
                    },
                    example: [{ id: 'uuid-1', priorityLevel: 1 }, { id: 'uuid-2', priorityLevel: 2 }],
                  },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Priorities updated successfully' },
        },
      },
    },
    '/contacts/{id}': {
      get: {
        summary: 'Get details for a single contact',
        tags: ['Trusted Contacts'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    contact: { $ref: '#/components/schemas/Contact' },
                  },
                },
              },
            },
          },
        },
      },
      put: {
        summary: 'Modify a trusted contact',
        tags: ['Trusted Contacts'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateContactRequest' },
            },
          },
        },
        responses: {
          '200': { description: 'Contact updated successfully' },
        },
      },
      delete: {
        summary: 'Soft delete a trusted contact',
        tags: ['Trusted Contacts'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Contact removed successfully' },
        },
      },
    },
    '/sessions/start': {
      post: {
        summary: 'Initiate a new active travel session',
        tags: ['Travel Sessions'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/StartSessionRequest' },
            },
          },
        },
        responses: {
          '201': {
            description: 'Travel session created',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    session: {
                      type: 'object',
                      properties: {
                        id: { type: 'string', format: 'uuid' },
                        shareToken: { type: 'string' },
                        status: { type: 'string', example: 'active' },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/sessions/active': {
      get: {
        summary: 'Get active travel session if any exists',
        tags: ['Travel Sessions'],
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    session: { type: 'object', nullable: true },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/sessions/{id}/ping': {
      post: {
        summary: 'Upload location ping telemetry for an active session',
        tags: ['Travel Sessions'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/PingRequest' },
            },
          },
        },
        responses: {
          '200': { description: 'Telemetry logged successfully' },
        },
      },
    },
    '/sessions/{id}/end': {
      post: {
        summary: 'Gracefully complete a travel session',
        tags: ['Travel Sessions'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Travel session completed' },
        },
      },
    },
    '/sessions/{id}/sos': {
      post: {
        summary: 'Manually trigger an SOS state for the session',
        tags: ['Travel Sessions'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  message: { type: 'string', example: 'Need help immediately!' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'SOS alarm raised' },
        },
      },
    },
    '/sessions/{id}/checkin': {
      post: {
        summary: 'Resolve pending alert timer indicating user is safe',
        tags: ['Travel Sessions'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Alert cancelled, safety verified' },
        },
      },
    },
    '/sessions/track/{token}': {
      get: {
        summary: 'Retrieve live travel session metadata for public sharing link',
        tags: ['Public Journey Tracking'],
        security: [],
        parameters: [
          { name: 'token', in: 'path', required: true, schema: { type: 'string' } },
        ],
        responses: {
          '200': { description: 'Session track payload' },
          '404': { description: 'Journey session not found or link expired' },
        },
      },
    },
    '/zones': {
      get: {
        summary: 'Get list of reported unsafe zones',
        tags: ['Crowdsourced Zones'],
        parameters: [
          { name: 'page', in: 'query', schema: { type: 'integer', default: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 20 } },
        ],
        responses: {
          '200': { description: 'Paginated zones response' },
        },
      },
      post: {
        summary: 'Report a new unsafe zone entry',
        tags: ['Crowdsourced Zones'],
        description: 'Rate-limited to 5 reports per hour per IP address.',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/ReportZoneRequest' },
            },
          },
        },
        responses: {
          '201': { description: 'Zone report submitted for moderation' },
        },
      },
    },
    '/zones/nearby': {
      get: {
        summary: 'Find reported unsafe zones around coordinates',
        tags: ['Crowdsourced Zones'],
        parameters: [
          { name: 'lat', in: 'query', required: true, schema: { type: 'number' } },
          { name: 'lng', in: 'query', required: true, schema: { type: 'number' } },
          { name: 'radiusMeters', in: 'query', schema: { type: 'integer', default: 1000 } },
        ],
        responses: {
          '200': { description: 'List of zones in radius' },
        },
      },
    },
    '/zones/{id}/vote': {
      post: {
        summary: 'Upvote or downvote validity of an unsafe zone report',
        tags: ['Crowdsourced Zones'],
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string', format: 'uuid' } },
        ],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['isUpvote'],
                properties: {
                  isUpvote: { type: 'boolean', example: true },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Vote saved successfully' },
        },
      },
    },
    '/evidence': {
      get: {
        summary: 'Retrieve collected evidence logs for user',
        tags: ['Evidence Vault'],
        parameters: [
          { name: 'sessionId', in: 'query', required: false, schema: { type: 'string', format: 'uuid' } },
        ],
        responses: {
          '200': { description: 'Evidence files list' },
        },
      },
      post: {
        summary: 'Save text note evidence log',
        tags: ['Evidence Vault'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: { $ref: '#/components/schemas/CreateEvidenceRequest' },
            },
          },
        },
        responses: {
          '201': { description: 'Evidence logged' },
        },
      },
    },
    '/evidence/upload': {
      post: {
        summary: 'Upload binary file evidence (audio/video/photo)',
        tags: ['Evidence Vault'],
        requestBody: {
          required: true,
          content: {
            'multipart/form-data': {
              schema: {
                type: 'object',
                required: ['file'],
                properties: {
                  file: { type: 'string', format: 'binary' },
                  sessionId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: {
          '201': { description: 'File uploaded and encrypted' },
        },
      },
    },
    '/evidence/export-pdf': {
      post: {
        summary: 'Export evidence logs to PDF file',
        tags: ['Evidence Vault'],
        requestBody: {
          required: false,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  sessionId: { type: 'string', format: 'uuid' },
                },
              },
            },
          },
        },
        responses: {
          '200': {
            description: 'PDF generated successfully',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: {
                    success: { type: 'boolean', example: true },
                    url: { type: 'string', example: '/exports/evidence-uuid.pdf' },
                  },
                },
              },
            },
          },
        },
      },
    },
    '/users/me': {
      get: {
        summary: 'Get active profile user payload',
        tags: ['User Settings'],
        responses: {
          '200': { description: 'Active profile details' },
        },
      },
      put: {
        summary: 'Update active user profile data',
        tags: ['User Settings'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  name: { type: 'string', example: 'John Doe' },
                  dateOfBirth: { type: 'string', format: 'date', example: '1995-05-15' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Profile updated' },
        },
      },
    },
    '/users/notification-settings': {
      get: {
        summary: 'Read user notification switches',
        tags: ['User Settings'],
        responses: {
          '200': { description: 'Settings values' },
        },
      },
      put: {
        summary: 'Update user notification flags',
        tags: ['User Settings'],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                properties: {
                  notifyJourneyStart: { type: 'boolean' },
                  notifyJourneyEnd: { type: 'boolean' },
                  notifyBatteryLow: { type: 'boolean' },
                  notifyViaSms: { type: 'boolean' },
                  notifyViaEmail: { type: 'boolean' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Notification settings updated' },
        },
      },
    },
    '/admin/login': {
      post: {
        summary: 'Authenticate admin portal user',
        tags: ['Admin Management'],
        security: [],
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['email', 'password'],
                properties: {
                  email: { type: 'string', format: 'email', example: 'admin@saferoam.com' },
                  password: { type: 'string', format: 'password', example: 'StrongAdminPass123!' },
                },
              },
            },
          },
        },
        responses: {
          '200': { description: 'Successful login; credentials are set only in the Secure HttpOnly admin cookie.' },
        },
      },
    },
    '/admin/dashboard/stats': {
      get: {
        summary: 'Retrieve stats counts for dashboard widgets',
        tags: ['Admin Management'],
        responses: {
          '200': { description: 'Stats payload' },
        },
      },
    },
  },
};
