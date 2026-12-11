import type { ComponentType, ReactNode } from "react";
import type { z } from "zod";
import type { ComponentEnvelope } from "../protocol/schema.ts";
import type { Scope } from "./context.tsx";

export interface RegistryEntry {
  readonly name: string;
  readonly render: (component: ComponentEnvelope, scope: Scope) => ReactNode | null;
}

export type ComponentRegistry = Readonly<Record<string, RegistryEntry>>;

export interface ViewProps<Node> {
  readonly node: Node;
  readonly scope: Scope;
}

export function entry<S extends z.ZodType>(
  definition: { readonly name: string; readonly schema: S },
  View: ComponentType<ViewProps<z.infer<S>>>,
): RegistryEntry {
  return {
    name: definition.name,
    render: (component, scope) => {
      const parsed = definition.schema.safeParse(component);
      return parsed.success ? <View node={parsed.data} scope={scope} /> : null;
    },
  };
}

export function createRegistry(
  ...groups: readonly (readonly RegistryEntry[])[]
): ComponentRegistry {
  return Object.fromEntries(groups.flat().map((item) => [item.name, item]));
}
