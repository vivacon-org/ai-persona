import type { Dispatch, SetStateAction } from "react";

export type State<Value> = [Value, Dispatch<SetStateAction<Value>>];
