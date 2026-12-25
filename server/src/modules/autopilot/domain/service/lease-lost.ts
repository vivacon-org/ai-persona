/** Another worker took the run over, or the user changed it: this one must not write any more. */
export class LeaseLost extends Error {}
