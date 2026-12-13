export interface RawOption {
  id?: string;
  category?: string;
  type?: string;
  currentValue?: string;
  options?: Array<{ value?: string; name?: string; options?: Array<{ value?: string; name?: string }> }>;
}
