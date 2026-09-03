import { Router, type IRouter } from 'express';
import type { Response, NextFunction } from 'express';
import Joi from 'joi';
import { adminAuthMiddleware } from '../middleware/adminAuth.middleware.js';
import { strictLimiter } from '../middleware/rateLimiter.js';
import {
  getLiveOperations,
  getUserIntelligence,
  getRiskDashboard,
  getRiskEntities,
  getHighRiskUsers,
  createFraudCase,
  listFraudCases,
  patchFraudCase,
  listSupportTickets,
  createSupportTicket,
  patchSupportTicket,
  listIncidents,
  createIncident,
  patchIncident,
  listAuditLogs,
  listFeatureFlags,
  createFeatureFlag,
  patchFeatureFlag,
  listCampaigns,
  createCampaign,
  getCampaignAnalytics,
  createAccessGrant,
  patchAccessGrant,
  listAccessGrants,
  executeExplorerQuery,
  createAutomationRule,
  listAutomationRules,
  patchAutomationRule,
  getSecurityEvents,
  getSecurityThreats,
  queryAiCopilot,
  getExplorerMetadata,
  getAdminUiMetadata
} from '../controllers/admin-evolution.controller.js';

const router: IRouter = Router();

// Validation Middlewares
const validateBody = (schema: Joi.ObjectSchema) => (req: any, _res: Response, next: NextFunction) => {
  const { error, value } = schema.validate(req.body, { abortEarly: false });
  if (error) { next(error); return; }
  req.body = value;
  next();
};

// Joi schemas
const fraudSchema = Joi.object({
  userId: Joi.string().uuid().optional(),
  reason: Joi.string().required(),
  evidence: Joi.object().optional()
});

const patchFraudSchema = Joi.object({
  status: Joi.string().valid('open', 'under_investigation', 'dismissed', 'resolved').optional(),
  resolutionNote: Joi.string().optional()
});

const ticketSchema = Joi.object({
  userId: Joi.string().uuid().required(),
  subject: Joi.string().required(),
  description: Joi.string().required(),
  priority: Joi.string().valid('low', 'medium', 'high', 'urgent').optional()
});

const patchTicketSchema = Joi.object({
  status: Joi.string().valid('open', 'in_progress', 'resolved', 'closed').optional(),
  priority: Joi.string().valid('low', 'medium', 'high', 'urgent').optional(),
  assignedToAdminId: Joi.string().uuid().optional(),
  resolutionNote: Joi.string().optional()
});

const incidentSchema = Joi.object({
  severity: Joi.string().valid('P1', 'P2', 'P3', 'P4').required(),
  title: Joi.string().required(),
  description: Joi.string().required(),
  responders: Joi.array().items(Joi.string()).optional()
});

const patchIncidentSchema = Joi.object({
  status: Joi.string().valid('open', 'investigating', 'mitigated', 'resolved', 'closed').optional(),
  rootCause: Joi.string().optional(),
  postmortem: Joi.string().optional(),
  responders: Joi.array().items(Joi.string()).optional(),
  timelineEvent: Joi.string().optional()
});

const flagSchema = Joi.object({
  key: Joi.string().required(),
  description: Joi.string().optional(),
  isEnabled: Joi.boolean().optional(),
  percentageRollout: Joi.number().min(0).max(100).optional(),
  targetedUserIds: Joi.array().items(Joi.string().uuid()).optional(),
  targetedCountries: Joi.array().items(Joi.string()).optional()
});

const patchFlagSchema = Joi.object({
  description: Joi.string().optional(),
  isEnabled: Joi.boolean().optional(),
  percentageRollout: Joi.number().min(0).max(100).optional(),
  targetedUserIds: Joi.array().items(Joi.string().uuid()).optional(),
  targetedCountries: Joi.array().items(Joi.string()).optional()
});

const campaignSchema = Joi.object({
  name: Joi.string().required(),
  channel: Joi.string().valid('EMAIL', 'SMS', 'PUSH', 'IN_APP').required(),
  subject: Joi.string().optional(),
  message: Joi.string().required(),
  scheduledAt: Joi.date().iso().optional()
});

const grantSchema = Joi.object({
  roleId: Joi.string().uuid().optional(),
  permissionId: Joi.string().uuid().optional(),
  expiresAt: Joi.date().iso().required(),
  reason: Joi.string().required()
});

const patchGrantSchema = Joi.object({
  status: Joi.string().valid('pending', 'approved', 'rejected', 'expired').required()
});

const explorerSchema = Joi.object({
  entity: Joi.string().required(),
  columns: Joi.array().items(Joi.string().required()).min(1).unique().required(),
  limit: Joi.number().optional(),
  filters: Joi.array().items(Joi.object({
    field: Joi.string().required(),
    operator: Joi.string().valid('equals', 'contains').required(),
    value: Joi.any().required()
  })).optional()
});

const ruleSchema = Joi.object({
  name: Joi.string().required(),
  triggerType: Joi.string().required(),
  conditions: Joi.object().required(),
  actions: Joi.array().items(Joi.object()).required()
});

const patchRuleSchema = Joi.object({
  isActive: Joi.boolean().optional(),
  name: Joi.string().optional(),
  conditions: Joi.object().optional(),
  actions: Joi.array().items(Joi.object()).optional()
});

const copilotSchema = Joi.object({
  query: Joi.string().required()
});

// Protect all routes with adminAuthMiddleware
router.use(adminAuthMiddleware);

// Routes mounting
router.get('/operations/live', getLiveOperations);
router.get('/users/:id/intelligence', getUserIntelligence);

// Risk & Fraud
router.get('/risk/dashboard', getRiskDashboard);
router.get('/risk/entities', getRiskEntities);
router.get('/risk/high-risk-users', getHighRiskUsers);

router.post('/fraud/cases', validateBody(fraudSchema), createFraudCase);
router.get('/fraud/cases', listFraudCases);
router.patch('/fraud/cases/:id', validateBody(patchFraudSchema), patchFraudCase);

// Support & Incidents
router.get('/support/tickets', listSupportTickets);
router.post('/support/tickets', validateBody(ticketSchema), createSupportTicket);
router.patch('/support/tickets/:id', validateBody(patchTicketSchema), patchSupportTicket);

router.get('/incidents', listIncidents);
router.post('/incidents', validateBody(incidentSchema), createIncident);
router.patch('/incidents/:id', validateBody(patchIncidentSchema), patchIncident);

// Audit
router.get('/audit', listAuditLogs);

// Feature Flags
router.get('/feature-flags', listFeatureFlags);
router.post('/feature-flags', validateBody(flagSchema), createFeatureFlag);
router.patch('/feature-flags/:id', validateBody(patchFlagSchema), patchFeatureFlag);

// Notification Campaigns
router.get('/campaigns', listCampaigns);
router.post('/campaigns', validateBody(campaignSchema), createCampaign);
router.get('/campaigns/:id/analytics', getCampaignAnalytics);

// Access Governance
router.get('/governance/grants', listAccessGrants);
router.post('/governance/grants', validateBody(grantSchema), createAccessGrant);
router.patch('/governance/grants/:id', validateBody(patchGrantSchema), patchAccessGrant);

// Data Explorer
router.get('/ui/metadata', getAdminUiMetadata);
router.get('/reports/metadata', getExplorerMetadata);
router.post('/reports/query', validateBody(explorerSchema), executeExplorerQuery);

// Automation Rules
router.get('/automations', listAutomationRules);
router.post('/automations', validateBody(ruleSchema), createAutomationRule);
router.patch('/automations/:id', validateBody(patchRuleSchema), patchAutomationRule);

// Security Operations
router.get('/security/events', getSecurityEvents);
router.get('/security/threats', getSecurityThreats);

// AI Copilot
router.post('/copilot/query', strictLimiter, validateBody(copilotSchema), queryAiCopilot);

export default router;
