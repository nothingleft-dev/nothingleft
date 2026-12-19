import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { IssueFlowSetupSchema, PutIssueFlowSetupBodySchema, successEnvelope } from '@nothingleft/types';
import { orgHints } from '@lib/request';
import { requireAuth } from '@middleware/auth';
import type { IssueFlowService } from '@services/issue-flow.service';

type Deps = { issueFlow: IssueFlowService };

const KeyParams = z.object({ key: z.string().min(1).max(20) });
const one = successEnvelope(IssueFlowSetupSchema);

const issueFlowRoutes: FastifyPluginAsyncZod<Deps> = async (app, { issueFlow: service }) => {
  app.addHook('preHandler', requireAuth);
  const path = '/v1/projects/:key/issue-flow';

  app.get(path, { schema: { params: KeyParams, response: { 200: one } } }, async (request, reply) =>
    reply.ok(await service.getSetup(request.principal!, request.params.key, orgHints(request))),
  );

  app.put(
    path,
    { schema: { params: KeyParams, body: PutIssueFlowSetupBodySchema, response: { 200: one } } },
    async (request, reply) =>
      reply.ok(
        await service.putSetup(request.principal!, request.params.key, request.body, request.ip, orgHints(request)),
      ),
  );

  app.delete(path, { schema: { params: KeyParams, response: { 200: one } } }, async (request, reply) =>
    reply.ok(await service.resetSetup(request.principal!, request.params.key, request.ip, orgHints(request))),
  );
};

export default issueFlowRoutes;
