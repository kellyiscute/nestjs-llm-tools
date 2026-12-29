import { SetMetadata } from "@nestjs/common";
import { TOOLS_METAKEY, TOOL_PARAM_METAKEY } from "./constants";
import { getParamName } from "./utils";
import type { LlmToolParam, ToolParamOptions } from "./types";

export const LlmTool = (description: string): MethodDecorator => {
  const setMeta = SetMetadata(TOOLS_METAKEY, { description });
  return (target, propertyKey, descriptor) => {
    if (typeof descriptor.value !== "function") {
      throw new Error(`@LlmTool can only be applied to methods (${String(propertyKey)}).`);
    }
    if (Reflect.hasOwnMetadata(TOOLS_METAKEY, descriptor.value)) {
      throw new Error(`Duplicate @LlmTool declaration on "${String(propertyKey)}".`);
    }
    return setMeta(target, propertyKey, descriptor);
  };
};

type PRIMITIVES = "string" | "number" | "boolean";
const PRIMITIVE_TYPE_MAP: Map<object, PRIMITIVES> = new Map();
PRIMITIVE_TYPE_MAP.set(String, "string");
PRIMITIVE_TYPE_MAP.set(Number, "number");
PRIMITIVE_TYPE_MAP.set(Boolean, "boolean");

export const ToolParam = (option?: ToolParamOptions) => {
  return function (target: object, propertyKey: string | symbol, parameterIndex: number) {
    if (propertyKey === undefined) {
      throw new Error("@ToolParam can only be applied to method parameters.");
    }

    const existingMeta =
      (Reflect.getOwnMetadata(TOOL_PARAM_METAKEY, target, propertyKey) as
        | Record<number, LlmToolParam>
        | undefined) ?? {};

    if (Object.hasOwn(existingMeta, parameterIndex)) {
      throw new Error(
        `Duplicate @ToolParam at parameter index ${parameterIndex} of "${String(propertyKey)}".`,
      );
    }

    // Try to infer the name using TypeScript if not provided
    const name = option?.name ?? getParamName(target, propertyKey.toString(), parameterIndex);
    if (!name) {
      throw new Error(
        `Cannot infer parameter name. Please specify the 'name' option in ToolParam for ${target}.${propertyKey.toString()}[${parameterIndex}].`,
      );
    }

    // Try to infer the type using reflect-metadata if not provided
    let type: LlmToolParam["type"] | undefined = option?.type;
    if (type == null) {
      const designTypes = Reflect.getMetadata("design:paramtypes", target, propertyKey) as
        | unknown[]
        | undefined;
      const designType = designTypes?.[parameterIndex];
      if (!designType || !PRIMITIVE_TYPE_MAP.has(designType as object)) {
        throw new Error(
          `Cannot use inferred type ${String(designType)} except for number, string or boolean`,
        );
      }
      type = PRIMITIVE_TYPE_MAP.get(designType as object);
    }

    if (!type) {
      throw new Error(
        `Cannot infer parameter type. Please specify the 'type' option in ToolParam for ${target}.${propertyKey.toString()}[${parameterIndex}].`,
      );
    }

    const resolvedParam: LlmToolParam = {
      ...(option?.description !== undefined ? { description: option.description } : {}),
      name,
      type,
    };

    Reflect.defineMetadata(
      TOOL_PARAM_METAKEY,
      { ...existingMeta, [parameterIndex]: resolvedParam },
      target,
      propertyKey,
    );
  };
};
