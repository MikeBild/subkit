export function localGateway(port) {
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535) throw new Error('Invalid fixture port');
  return {
    name: 'Synthetic local gateway', kind: 'openai_compatible', preset_id: 'litellm',
    base_url: 'http://127.0.0.1:' + port + '/v1', api_key: 'synthetic-offline',
    verify_model: 'gpt-4.1-mini',
  };
}

export const modelStep = {
  id: 'ask',
  kind: 'model',
  depends_on: ['prepare'],
  prompt: 'Return a synthetic summary for monthly-spend-marker',
  output_schema: {
    type: 'object',
    additionalProperties: false,
    required: ['summary'],
    properties: {summary: {type: 'string'}},
  },
};
