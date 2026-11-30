const bearer = [{ bearerAuth: [] } as Record<string, string[]>];
const pathId = [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }];
const pathTextId = (name: string) => [{ in: 'path', name, required: true, schema: { type: 'string' } }];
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
      'Unified REST API for Verma Hub: incentives, feedback (with true per-submission anonymity) and overtime. Bot-issued short-lived JWTs carry telegram_id and domain scopes. Mini App initData exchange is available at POST /auth/miniapp.',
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
      OvertimeEvent: object(
        {
          id: { type: 'integer' },
          title: { type: 'string' },
          days: { type: 'array', items: { type: 'string' } },
          timeSlots: { type: 'object' },
          maxAgents: { type: 'integer', nullable: true },
          deadline: { type: 'string', format: 'date-time', nullable: true },
          allowedClasses: { type: 'array', items: { type: 'string' } },
          disabledDays: { type: 'array', items: { type: 'string' } },
        },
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
    '/api/overtime/events': {
      get: {
        tags: ['Overtime'],
        security: bearer,
        summary: 'List open OT events',
        responses: ok('Open events'),
      },
      post: {
        tags: ['Overtime', 'Admin'],
        security: bearer,
        summary: 'Create an OT event',
        requestBody: jsonBody({ $ref: '#/components/schemas/OvertimeEvent' }),
        responses: { 201: { description: 'Created event' } },
      },
    },
    '/api/overtime/agents/{telegramId}/rename': {
      post: {
        tags: ['Overtime', 'Admin'],
        security: bearer,
        summary: 'Rename a saved overtime roster agent',
        parameters: pathTextId('telegramId'),
        requestBody: jsonBody(object({ agentName: { type: 'string' } }, ['agentName'])),
        responses: ok('Renamed agent'),
      },
    },
    '/api/overtime/signup': {
      post: {
        tags: ['Overtime'],
        security: bearer,
        summary: 'Commit an OT signup under a row lock with server-side revalidation',
        description:
          'Cross-event conflict is same-day only across open events; capacity counts distinct agents; deadline closure is asynchronous.',
        requestBody: jsonBody(
          object(
            {
              eventId: { type: 'integer' },
              agentName: { type: 'string' },
              day: { type: 'string' },
              hours: { type: 'number' },
              classType: { type: 'string' },
            },
            ['eventId', 'agentName', 'day', 'hours', 'classType'],
          ),
        ),
        responses: ok('created / exists / gone / closed / full / duplicate_day / day_disabled / class_not_allowed / invalid_day / invalid_hours / deadline_passed'),
      },
    },
    '/api/overtime/events/{id}/approve': {
      post: {
        tags: ['Overtime', 'Admin'],
        security: bearer,
        summary: 'Review-first closure: post the final list and CSV after admin approval',
        parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'integer' } }],
        responses: ok('Posted state and CSV filename'),
      },
    },
    '/api/incentives/employees': {
      get: operation(['Incentives', 'Admin'], 'List employee records'),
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
    '/api/overtime/agents': {
      get: {
        tags: ['Overtime', 'Admin'],
        security: bearer,
        summary: 'List saved overtime roster agents',
        responses: ok('Agents'),
      },
      post: operation(['Overtime'], 'Create or update the caller’s overtime agent profile', {
        requestBody: jsonBody(object({ agentName: { type: 'string' }, username: { type: 'string', nullable: true } }, ['agentName'])),
      }),
    },
    '/api/overtime/my': {
      get: operation(['Overtime'], 'Active and closed signups for the caller'),
    },
    '/api/overtime/agent': {
      get: operation(['Overtime'], 'Current overtime agent profile'),
    },
    '/api/overtime/days-blocked': {
      get: operation(['Overtime'], 'Days already booked by the caller in other open events', {
        parameters: [{ in: 'query', name: 'eventId', required: true, schema: { type: 'integer' } }],
      }),
    },
    '/api/overtime/events/{id}': {
      get: operation(['Overtime'], 'Open event details for signup review', {
        parameters: pathId,
      }),
      patch: operation(['Overtime', 'Admin'], 'Update an OT event', {
        parameters: pathId,
        requestBody: jsonBody({ $ref: '#/components/schemas/OvertimeEvent' }),
      }),
    },
    '/api/overtime/events/{id}/publish': {
      post: operation(['Overtime', 'Admin'], 'Post an OT announcement and signup keyboard to the group', {
        parameters: pathId,
        requestBody: jsonBody(object({ botUsername: { type: 'string', default: '' } })),
      }),
    },
    '/api/overtime/events/{id}/close': {
      post: operation(['Overtime', 'Admin'], 'Begin review-first closure (deadline, capacity or manual)', {
        parameters: pathId,
        requestBody: jsonBody(
          object({ reason: { type: 'string', enum: ['deadline', 'capacity', 'manual'], default: 'manual' } }),
        ),
      }),
    },
    '/api/overtime/events/{id}/cancel': {
      post: operation(['Overtime', 'Admin'], 'Cancel and delete an OT event', { parameters: pathId }),
    },
    '/api/overtime/events/{id}/disabled-days': {
      post: operation(['Overtime', 'Admin'], 'Close or reopen individual event days', {
        parameters: pathId,
        requestBody: jsonBody(
          object({ days: { type: 'array', items: { type: 'string' } }, botUsername: { type: 'string', default: '' } }, ['days']),
        ),
      }),
    },
    '/api/overtime/events/{id}/signups': {
      get: operation(['Overtime', 'Admin'], 'List signups for an event in legacy day order', {
        parameters: pathId,
      }),
    },
    '/api/overtime/signups/{id}/remove': {
      post: operation(['Overtime', 'Admin'], 'Remove one signup', { parameters: pathId }),
    },
    '/api/overtime/events/{id}/status': {
      get: operation(['Overtime', 'Admin'], 'Current closure/approval status text', { parameters: pathId }),
    },
    '/api/overtime/events/{id}/summary': {
      get: operation(['Overtime', 'Admin'], 'Unique agents, slots and total hours', { parameters: pathId }),
    },
    '/api/overtime/events/{id}/export': {
      get: operation(['Overtime', 'Admin'], 'Download the legacy-order CSV export', {
        parameters: pathId,
        responses: { 200: { description: 'text/csv export' } },
      }),
    },
    '/api/overtime/cleanup': {
      post: operation(['Overtime', 'Admin'], 'Prune old closed events', {
        requestBody: jsonBody(object({ days: { type: 'integer', default: 30 } })),
      }),
    },
    '/api/overtime/admins': {
      get: operation(['Overtime', 'Admin'], 'List runtime overtime admins'),
      post: operation(['Overtime', 'Admin'], 'Add a runtime overtime admin', {
        requestBody: jsonBody(object({ telegramId: { type: 'string' }, name: { type: 'string' } }, ['telegramId'])),
      }),
    },
    '/api/overtime/admins/{telegramId}': {
      delete: operation(['Overtime', 'Admin'], 'Remove a runtime overtime admin', {
        parameters: [{ in: 'path', name: 'telegramId', required: true, schema: { type: 'string' } }],
      }),
    },
    '/api/overtime/is-admin': {
      get: operation(['Overtime', 'Admin'], 'Whether the caller is an overtime admin'),
    },
    '/api/apps': {
      get: operation(['Platform'], 'List apps available to the caller'),
    },
    '/api/admin/apps': {
      get: operation(['Platform', 'Admin'], 'List every app with its visibility state'),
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
    { name: 'Overtime' },
    { name: 'Admin' },
  ],
};
