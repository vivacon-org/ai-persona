export interface SchemaNode {
  type: "STRING" | "ARRAY" | "OBJECT";
  items?: SchemaNode;
  properties?: Record<string, SchemaNode>;
  required?: string[];
}
