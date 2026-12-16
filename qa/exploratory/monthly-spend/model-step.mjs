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
