const bearer = [{ bearerAuth: [] } as Record<string, string[]>];
const pathId = [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }];
const ok = (description: string) => ({ 200: { description } });
const jsonBody = (schema: Record<string, unknown>) => ({
  required: true,
  content: { 'application/json': { schema } },
});

const object = (properties: Record<string, unknown>, required: string[] = []) => ({
  type: 'object',
  properties,
  required,
});

const operation = (tags: string[], summary: string, extra: Record<string, unknown> = {}) => ({
  tags,
  security: bearer,
  summary,
  ...extra,
  responses: extra.responses ?? ok(summary),
});

export const openapiDocument = {
  openapi: '3.0.3',
  info: {
    title: 'Verma Hub API',
    version: '0.1.0',
    description:
      'Unified REST API for Verma Hub: incentives, feedback (with true per-submission anonymity), apps and platform administration. Bot-issued short-lived JWTs carry telegram_id and domain scopes. Mini App initData exchange is available at POST /auth/miniapp.',
  },
  servers: [{ url: '/' }],
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
    },
    schemas: {
      Error: object(
        { error: { type: 'string' }, message: { type: 'string' } },
        ['error', 'message'],
      ),
      Incentive: object({
        month: { type: 'string', example: 'November-2026' },
        amount: { type: 'number' },
        currency: { type: 'string', example: 'ETB' },
      }),
      ImportRow: object(
        {
          fullName: { type: 'string' },
          amount: { type: 'number' },
          resolution: { type: 'string', enum: ['create', 'link', 'ignore'] },
          employeeId: { type: 'integer', nullable: true },
        },
        ['fullName', 'amount', 'resolution'],
      ),
    },
  },
  paths: {
    '/health': {
      get: {
        tags: ['Platform'],
        summary: 'DB-backed health check',
        responses: ok('Service status including database connectivity'),
      },
    },
    '/auth/miniapp': {
      post: {
        tags: ['Auth'],
        summary: 'Exchange validated Telegram WebApp initData for a Verma Hub token',
        requestBody: jsonBody(object({ initData: { type: 'string' } }, ['initData'])),
        responses: ok('JWT token, granted scopes and telegram_id'),
      },
    },
    '/internal/token': {
      post: {
        tags: ['Auth'],
        summary: 'Bot-only token issuance (requires x-bot-secret header)',
        parameters: [
          {
            in: 'header',
            name: 'x-bot-secret',
            required: true,
            schema: { type: 'string' },
          },
        ],
        requestBody: jsonBody(
          object(
            {
              telegramId: { type: 'string' },
              requestedScopes: { type: 'array', items: { type: 'string' } },
              isAdminGroupMember: { type: 'boolean' },
              chatId: { type: 'string' },
            },
            ['telegramId'],
          ),
        ),
        responses: ok('JWT token with scopes derived from the role table'),
      },
    },
    '/api/incentives/me': {
      get: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Current user profile and link state',
        responses: { ...ok('Profile'), 403: { description: 'NOT_LINKED' } },
      },
    },
    '/api/overtime/me': {
      get: {
        tags: ['Overtime'], security: bearer, summary: 'Saved agent name, active signups and closed history',
        responses: ok('The name is immutable after first signup'),
      },
    },
    '/api/overtime/events': {
      get: {
        tags: ['Overtime'], security: bearer, summary: 'Open OT events with this agent’s day eligibility',
        responses: ok('Open events, available slots, capacity and signup conflicts'),
      },
    },
    '/api/overtime/profile': {
      post: {
        tags: ['Overtime'], security: bearer, summary: 'Set the roster name once for this Telegram account',
        requestBody: jsonBody(object({ agentName: { type: 'string', minLength: 2, maxLength: 100 } }, ['agentName'])),
        responses: ok('Saved immutable agent name; existing names are returned unchanged'),
      },
    },
    '/api/overtime/signup': {
      post: {
        tags: ['Overtime'], security: bearer, summary: 'Submit selected days and validate them atomically against OT rules',
        requestBody: jsonBody(object({ eventId: { type: 'integer' }, selections: { type: 'array', items: { type: 'object' } }, classType: { type: 'string' } }, ['eventId', 'selections', 'classType'])),
        responses: ok('Per-day signup outcomes and current active signups'),
      },
    },
    '/api/overtime/admin/events': {
      get: { tags: ['Overtime'], security: bearer, summary: 'List OT events and signup details, excluding posted final lists (overtime admin)', responses: ok('Events and signups') },
      post: { tags: ['Overtime'], security: bearer, summary: 'Create and announce an OT event (overtime admin)', responses: ok('Created event') },
    },
    '/api/overtime/admin/cleanup': {
      get: {
        tags: ['Overtime'], security: bearer,
        summary: 'Preview closed OT events older than N days, with signup counts (overtime admin)',
        parameters: [{ in: 'query', name: 'days', schema: { type: 'integer', default: 30, minimum: 1, maximum: 3650 } }],
        responses: ok('Days, matching events and total signups'),
      },
      post: {
        tags: ['Overtime'], security: bearer,
        summary: 'Delete the previewed closed OT events and their signups (overtime admin)',
        requestBody: jsonBody(object({ days: { type: 'integer' }, eventIds: { type: 'array', items: { type: 'integer' } } }, ['eventIds'])),
        responses: ok('Number of deleted events and signups'),
      },
    },
    '/api/incentives/current': {
      get: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Latest incentive (frozen rule: newest by createdAt)',
        responses: ok('Incentive or null'),
      },
    },
    '/api/incentives/history': {
      get: {
        tags: ['Incentives'],
        security: bearer,
        parameters: [
          { in: 'query', name: 'months', schema: { type: 'integer', default: 6 } },
        ],
        summary: 'Incentive history, trimmed to the most recent 6 rows by default',
        responses: ok('History rows'),
      },
    },
    '/api/incentives/link': {
      post: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Link this Telegram ID to exactly one nameId',
        requestBody: jsonBody(
          object(
            {
              nameId: { type: 'string' },
              username: { type: 'string', nullable: true },
              firstName: { type: 'string' },
              lastName: { type: 'string' },
            },
            ['nameId'],
          ),
        ),
        responses: ok('Linked'),
      },
    },
    '/api/incentives/me/aliases': {
      get: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Aliases owned by the linked nameId',
        responses: ok('Alias list'),
      },
    },
    '/api/incentives/me/unlink': {
      post: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Unlink this Telegram ID from its own nameId',
        responses: ok('Unlinked'),
      },
    },
    '/api/incentives/me/alias': {
      post: {
        tags: ['Incentives'],
        security: bearer,
        summary: 'Add an alias to the linked nameId',
        requestBody: jsonBody(object({ alias: { type: 'string' } }, ['alias'])),
        responses: ok('Saved alias'),
      },
    },
    '/api/incentives/lookup': {
      get: {
        tags: ['Incentives'],
        security: bearer,
        parameters: [{ in: 'query', name: 'nameId', required: true, schema: { type: 'string' } }],
        summary: 'Exact and fuzzy nameId suggestions (Levenshtein distance ≤ 5)',
        responses: ok('Suggestions'),
      },
    },
    '/api/incentives/upload/preview': {
      post: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Preview the first sheet of an uploaded Excel file',
        requestBody: jsonBody(
          object({ fileName: { type: 'string' }, contentBase64: { type: 'string' } }, [
            'fileName',
            'contentBase64',
          ]),
        ),
        responses: ok('Preview rows with a default resolution and AUTO_MATCH / FUZZY_MATCH / NEW_USER'),
      },
    },
    '/api/incentives/import': {
      post: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Import incentives for a Month-Year key with alias creation and 6-row trim',
        requestBody: jsonBody(
          object(
            {
              month: {
                type: 'string',
                example: 'November-2026',
                description: 'Month-Year name or YYYY-MM. Normalized to Month-Year.',
              },
              rows: { type: 'array', items: { $ref: '#/components/schemas/ImportRow' } },
            },
            ['month', 'rows'],
          ),
        ),
        responses: ok('Import result and notification summary'),
      },
    },
    '/api/incentives/duplicates': {
      get: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Duplicate candidates at the frozen 0.80 similarity threshold',
        responses: ok('Duplicate pairs'),
      },
    },
    '/api/incentives/merge': {
      post: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Merge source employee into target, transferring incentives, aliases and link',
        requestBody: jsonBody(
          object({ targetEmployeeId: { type: 'integer' }, sourceEmployeeId: { type: 'integer' } }, [
            'targetEmployeeId',
            'sourceEmployeeId',
          ]),
        ),
        responses: ok('Merge result'),
      },
    },
    '/api/incentives/cleanup': {
      post: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Archive inactive employees (dry-run by default)',
        requestBody: jsonBody(object({ dryRun: { type: 'boolean', default: true } })),
        responses: ok('Cleanup summary'),
      },
    },
    '/api/incentives/broadcast': {
      post: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Queue an announcement to all linked users',
        requestBody: jsonBody(object({ message: { type: 'string' } }, ['message'])),
        responses: ok('Success and failure counts'),
      },
    },
    '/api/incentives/reports/monthly': {
      get: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Monthly report text',
        responses: ok('Report text'),
      },
    },
    '/api/incentives/reports/top': {
      get: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Top earners',
        responses: ok('Ranked rows'),
      },
    },
    '/api/incentives/reports/inactive': {
      get: {
        tags: ['Incentives', 'Admin'],
        security: bearer,
        summary: 'Employees missing from the latest month',
        responses: ok('Rows and latest month'),
      },
    },
    '/api/feedback/submit': {
      post: {
        tags: ['Feedback'],
        security: bearer,
        summary: 'Submit feedback with a per-submission anonymity choice',
        description:
          'Anonymous submissions are never linked to the sender in any readable table. Admins reply to the notification message; a sealed one-shot route delivers the reply.',
        requestBody: jsonBody(
          object(
            {
              content: { type: 'string' },
              mediaType: {
                type: 'string',
                enum: ['PHOTO', 'VIDEO', 'VOICE', 'AUDIO', 'DOCUMENT', 'STICKER', 'VIDEO_NOTE'],
              },
              mediaFileId: { type: 'string' },
              categoryId: { type: 'integer' },
              anonymous: { type: 'boolean' },
            },
            ['anonymous'],
          ),
        ),
        responses: ok('Alias, anonymity state and category'),
      },
    },
    '/api/feedback/categories': {
      get: {
        tags: ['Feedback'],
        security: bearer,
        summary: 'List active feedback categories',
        responses: ok('Categories'),
      },
    },
    '/api/feedback/reply-routes': {
      get: {
        tags: ['Feedback', 'Admin'],
        security: bearer,
        summary: 'List reply routes for admin reply selection',
        description: 'Returns only messageId, senderLabel and createdAt. Tokens and sender Telegram IDs are never exposed.',
        responses: ok('Routing metadata without sender identity'),
      },
    },
    '/api/feedback/reply': {
      post: {
        tags: ['Feedback', 'Admin'],
        security: bearer,
        summary: 'Reply to an anonymous submission via its sealed route',
        description: 'A followUpMessageId seals a fresh one-shot route so admins can continue replying to the latest bot message.',
        requestBody: jsonBody(
          object(
            {
              messageId: { type: 'integer' },
              text: { type: 'string' },
              followUpMessageId: { type: 'integer', nullable: true },
            },
            ['messageId', 'text'],
          ),
        ),
        responses: ok('Delivery accepted or route already consumed'),
      },
    },
    '/api/incentives/employees': {
      get: operation(['Incentives', 'Admin'], 'List employee records'),
    },
    '/api/incentives/employees/{id}': {
      delete: operation(['Incentives', 'Admin'], 'Delete an employee and all incentive history', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'integer' } },
        ],
      }),
    },
    '/api/incentives/upload': {
      post: operation(['Incentives', 'Admin'], 'Create a 24-hour reconciliation draft from an Excel upload', {
        requestBody: jsonBody(
          object(
            {
              fileName: { type: 'string' },
              contentBase64: { type: 'string' },
              sheetName: { type: 'string' },
            },
            ['fileName', 'contentBase64'],
          ),
        ),
      }),
    },
    '/api/incentives/reconciliations/pending': {
      get: operation(
        ['Incentives', 'Admin'],
        'Newest pending reconciliation draft for the caller (e.g. from a bot upload)',
      ),
    },
    '/api/incentives/reconciliations/{id}': {
      get: operation(['Incentives', 'Admin'], 'Load a pending reconciliation draft', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
        ],
      }),
      patch: operation(['Incentives', 'Admin'], 'Save row decisions or switch worksheet', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
        ],
      }),
      delete: operation(['Incentives', 'Admin'], 'Cancel a pending reconciliation draft', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
        ],
      }),
    },
    '/api/incentives/reconciliations/{id}/merge': {
      post: operation(['Incentives', 'Admin'], 'Merge two employees referenced by a draft', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
        ],
      }),
    },
    '/api/incentives/reconciliations/{id}/approve': {
      post: operation(['Incentives', 'Admin'], 'Approve server-stored rows and import incentives', {
        parameters: [
          { in: 'path', name: 'id', required: true, schema: { type: 'string' } },
        ],
      }),
    },
    '/api/incentives/stats': {
      get: operation(['Incentives', 'Admin'], 'Dashboard counts, latest month and six-month totals'),
    },
    '/api/incentives/notifications': {
      get: operation(['Incentives', 'Admin'], 'Recent notification audit rows', {
        parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', default: 20 } }],
      }),
    },
    '/api/incentives/recent-incentives': {
      get: operation(['Incentives', 'Admin'], 'Recent incentive rows with employee names', {
        parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', default: 10 } }],
      }),
    },
    '/api/incentives/admins': {
      get: operation(['Incentives', 'Admin'], 'List active incentive admins'),
      post: operation(['Incentives', 'Admin'], 'Grant the incentive admin scope'),
    },
    '/api/incentives/admins/remove': {
      post: operation(['Incentives', 'Admin'], 'Revoke the incentive admin scope'),
    },
    '/api/incentives/unlink': {
      post: operation(
        ['Incentives', 'Admin'],
        'Remove the Telegram link from a nameId',
        { requestBody: jsonBody(object({ nameId: { type: 'string' } }, ['nameId'])) },
      ),
    },
    '/api/incentives/alias': {
      post: operation(
        ['Incentives', 'Admin'],
        'Add a nameId alias using the frozen derivation rules',
        {
          requestBody: jsonBody(
            object({ employeeId: { type: 'integer' }, alias: { type: 'string' } }, [
              'employeeId',
              'alias',
            ]),
          ),
        },
      ),
    },
    '/api/incentives/reports/total': {
      get: operation(['Incentives', 'Admin'], 'Total incentives report'),
    },
    '/api/incentives/reports/recent': {
      get: operation(['Incentives', 'Admin'], 'Recent updates report', {
        parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', default: 10 } }],
      }),
    },
    '/api/incentives/reports/linking': {
      get: operation(['Incentives', 'Admin'], 'Account linking status report'),
    },
    '/api/incentives/reports/notifications': {
      get: operation(['Incentives', 'Admin'], 'Notification delivery history', {
        parameters: [{ in: 'query', name: 'limit', schema: { type: 'integer', default: 10 } }],
      }),
    },
    '/api/incentives/latest-month': {
      get: operation(['Incentives', 'Admin'], 'Latest Month-Year key'),
    },
    '/api/incentives/incentive': {
      post: operation(
        ['Incentives', 'Admin'],
        'Create or update one incentive row and trim history to six rows',
        {
          requestBody: jsonBody(
            object(
              {
                nameId: { type: 'string' },
                month: { type: 'string', example: 'November-2026' },
                amount: { type: 'number' },
              },
              ['nameId', 'month', 'amount'],
            ),
          ),
        },
      ),
    },
    '/api/incentives/employee': {
      post: operation(
        ['Incentives', 'Admin'],
        'Create or resolve an employee from a full name',
        { requestBody: jsonBody(object({ fullName: { type: 'string' } }, ['fullName'])) },
      ),
    },
    '/api/incentives/parse-name': {
      get: operation(['Incentives', 'Admin'], 'Derive a nameId from a full name', {
        parameters: [{ in: 'query', name: 'fullName', required: true, schema: { type: 'string' } }],
      }),
    },
    '/api/feedback/profile': {
      get: operation(['Feedback'], 'Current feedback profile, ban state and anonymity default'),
    },
    '/api/feedback/identity': {
      post: operation(
        ['Feedback'],
        'Refresh the sender identity stored for named replies',
        {
          requestBody: jsonBody(
            object({
              username: { type: 'string', nullable: true },
              firstName: { type: 'string' },
              lastName: { type: 'string' },
            }),
          ),
        },
      ),
    },
    '/api/feedback/anonymous-default': {
      post: operation(['Feedback'], 'Toggle the user default; each submission still chooses explicitly'),
    },
    '/api/feedback/categories/create': {
      post: operation(['Feedback', 'Admin'], 'Add a feedback category', {
        requestBody: jsonBody(object({ name: { type: 'string' } }, ['name'])),
      }),
    },
    '/api/feedback/categories/remove': {
      post: operation(['Feedback', 'Admin'], 'Remove a feedback category', {
        requestBody: jsonBody(object({ name: { type: 'string' } }, ['name'])),
      }),
    },
    '/api/feedback/ban': {
      post: operation(['Feedback', 'Admin'], 'Ban a feedback sender', {
        requestBody: jsonBody(object({ telegramId: { type: 'string' }, reason: { type: 'string' } }, ['telegramId'])),
      }),
    },
    '/api/feedback/unban': {
      post: operation(['Feedback', 'Admin'], 'Unban a feedback sender', {
        requestBody: jsonBody(object({ telegramId: { type: 'string' } }, ['telegramId'])),
      }),
    },
    '/api/feedback/stats': {
      get: operation(['Feedback', 'Admin'], 'Feedback user, ban and category statistics'),
    },
    '/api/apps': {
      get: operation(['Platform'], 'List apps available to the caller'),
    },
    '/api/admin/apps': {
      get: operation(['Platform', 'Admin'], 'List every app with its visibility state'),
    },
    '/api/admin/sentry/issues': {
      get: operation(['Platform', 'Admin'], 'List read-only Sentry issue summaries', {
        parameters: [
          {
            in: 'query',
            name: 'status',
            required: false,
            schema: { type: 'string', enum: ['unresolved', 'all'], default: 'unresolved' },
          },
        ],
      }),
    },
    '/api/admin/apps/{appId}': {
      patch: operation(['Platform', 'Admin'], 'Hide or show an app', {
        parameters: [{ in: 'path', name: 'appId', required: true, schema: { type: 'string' } }],
        requestBody: jsonBody(object({ isHidden: { type: 'boolean' } }, ['isHidden'])),
      }),
    },
    '/api/admin/roles': {
      get: {
        tags: ['Platform', 'Admin'],
        security: bearer,
        summary: 'List role grants',
        responses: ok('Roles'),
      },
      post: {
        tags: ['Platform', 'Admin'],
        security: bearer,
        summary: 'Grant or reactivate a domain scope',
        requestBody: jsonBody(
          object({ telegramId: { type: 'string' }, scope: { type: 'string' } }, [
            'telegramId',
            'scope',
          ]),
        ),
        responses: ok('Role'),
      },
    },
    '/api/admin/roles/{telegramId}/{scope}': {
      delete: operation(['Platform', 'Admin'], 'Revoke a role grant', {
        parameters: [
          { in: 'path', name: 'telegramId', required: true, schema: { type: 'string' } },
          { in: 'path', name: 'scope', required: true, schema: { type: 'string' } },
        ],
      }),
    },
    '/api/admin/scopes': {
      get: operation(['Platform', 'Admin'], 'List all valid domain scopes'),
    },
  },
  tags: [
    { name: 'Platform' },
    { name: 'Auth' },
    { name: 'Incentives' },
    { name: 'Feedback' },
    { name: 'Admin' },
  ],
};
