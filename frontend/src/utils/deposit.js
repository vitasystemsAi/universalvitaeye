/** Advance and security deposit are the same money; imported stays may have only one of the two filled in. */
export const depositOf = (tenant) => Number(tenant?.deposit_amount) || Number(tenant?.advance_amount) || 0;
