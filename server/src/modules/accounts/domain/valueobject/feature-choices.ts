/** Per feature, the providers the persona chose (true) or left out (false). A feature without an entry is automatic. */
export type FeatureChoices = Readonly<Record<string, Readonly<Record<string, boolean>>>>;
