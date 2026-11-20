import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import { ENDPOINTS } from '@talora/contracts';

const require = createRequire(import.meta.url);
const { validateOpenApiContracts } = require('../../../../scripts/validate-openapi-contracts.cjs') as {
  validateOpenApiContracts: () => { valid: boolean; errors: string[]; routeCount: number; specPathCount: number };
};

describe('OpenAPI contract parity', () => {
  it('maintains 100% 1:1 parity between OpenAPI spec and /api/v1 route handlers', () => {
    const result = validateOpenApiContracts();
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
    expect(result.routeCount).toBeGreaterThanOrEqual(72);
    expect(result.specPathCount).toBe(result.routeCount);
  });

  it('exposes real ENDPOINTS without phantom legacy routes', () => {
    const values = Object.values(ENDPOINTS).map(entry =>
      typeof entry === 'function' ? entry('sample-id') : entry,
    );
    for (const val of values) {
      expect(val).not.toContain('/invitations');
      expect(val).not.toBe('/submissions');
      expect(val).not.toBe('/imports');
      expect(val).not.toBe('/exports');
    }
    expect(ENDPOINTS.HEALTH).toBe('/health');
    expect(ENDPOINTS.MATERIALS).toBe('/materials');
    expect(ENDPOINTS.OFFERING_EXPORT('off-1')).toBe('/offerings/off-1/export');
  });
});
