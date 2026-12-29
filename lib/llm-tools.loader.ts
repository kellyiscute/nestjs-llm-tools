import { Inject, Injectable, Scope, type OnModuleInit } from "@nestjs/common";
import { DiscoveryService, MetadataScanner, Reflector } from "@nestjs/core";
import {
  MAPPED_TOOLS_TOKEN,
  MODULE_CONFIG_TOKEN,
  TOOL_CONTAINER_TOKEN,
  TOOL_PARAM_METAKEY,
  TOOLS_METAKEY,
} from "./constants";
import type { LlmToolsModuleOptions } from "./llm-tools.module";
import type {
  LlmToolDefinition,
  LlmToolParam,
  MappedToolDefinition,
  MappedToolParam,
} from "./types";

const FORBIDDEN_PARAM_NAMES = new Set(["__proto__", "constructor", "prototype"]);

@Injectable()
export class LlmToolsLoader implements OnModuleInit {
  constructor(
    private readonly discoveryService: DiscoveryService,
    private readonly metadataScanner: MetadataScanner,
    private readonly reflector: Reflector,
    @Inject(TOOL_CONTAINER_TOKEN)
    private readonly container: LlmToolDefinition[],
    @Inject(MAPPED_TOOLS_TOKEN)
    private readonly mapped: Record<string, MappedToolDefinition>,
    @Inject(MODULE_CONFIG_TOKEN)
    private readonly moduleOptions: LlmToolsModuleOptions,
  ) {}

  onModuleInit() {
    const providers = [
      ...this.discoveryService.getProviders(),
      ...this.discoveryService.getControllers(),
    ];

    const prefixClassName = this.moduleOptions.prefixClassName ?? true;
    const separator = this.moduleOptions.nameSeparator ?? "_";

    for (const provider of providers) {
      if (provider.isAlias) continue;

      const instance: unknown = provider.instance;
      const prototype: object | null | undefined =
        instance && typeof instance === "object"
          ? Object.getPrototypeOf(instance)
          : provider.metatype?.prototype;
      if (!prototype || prototype === Object.prototype) continue;

      const methods = this.metadataScanner.getAllMethodNames(prototype);
      const definedTools = methods
        .map((methodName) => {
          const method: unknown = Reflect.get(prototype, methodName);
          if (typeof method !== "function") return null;
          const metadata = this.reflector.get<{ description?: string } | undefined>(
            TOOLS_METAKEY,
            method,
          );
          return metadata !== undefined
            ? ([methodName, metadata, method as (...args: any[]) => any] as const)
            : null;
        })
        .filter(
          (entry): entry is readonly [string, { description?: string }, (...args: any[]) => any] =>
            entry !== null,
        );

      if (definedTools.length === 0) continue;

      if (provider.scope === Scope.TRANSIENT || !provider.isDependencyTreeStatic()) {
        throw new Error(
          `LLM tool provider "${String(provider.name)}" must have a static dependency tree (Scope.DEFAULT).`,
        );
      }
      if (!instance || typeof instance !== "object") {
        throw new Error(`LLM tool provider "${String(provider.name)}" is not initialized.`);
      }

      for (const [methodName, options, protoMethod] of definedTools) {
        const params =
          (Reflect.getOwnMetadata(TOOL_PARAM_METAKEY, prototype, methodName) as
            | Record<number, LlmToolParam>
            | undefined) ?? {};

        const name = prefixClassName
          ? `${String(provider.name)}${separator}${methodName}`
          : methodName;

        if (Object.hasOwn(this.mapped, name)) {
          throw new Error(`Duplicate LLM tool name "${name}".`);
        }

        const designParamTypes = Reflect.getMetadata("design:paramtypes", prototype, methodName) as
          | unknown[]
          | undefined;
        const boundMethod: unknown = Reflect.get(instance, methodName);
        const handler =
          typeof boundMethod === "function"
            ? (boundMethod as (...args: any[]) => any)
            : protoMethod;
        const handlerParamLen = designParamTypes?.length ?? handler.length;

        const mappedParams: Record<string, MappedToolParam> = Object.create(null);
        for (const [indexKey, param] of Object.entries(params)) {
          if (
            !param.name ||
            FORBIDDEN_PARAM_NAMES.has(param.name) ||
            Object.hasOwn(mappedParams, param.name)
          ) {
            throw new Error(`Invalid or duplicate parameter "${param.name}" in tool "${name}".`);
          }
          mappedParams[param.name] = {
            ...param,
            paramIndex: Number.parseInt(indexKey, 10),
          };
        }

        const definition: LlmToolDefinition = {
          name,
          description: options.description,
          parameters: params,
        };

        this.mapped[name] = {
          ...definition,
          handler,
          handlerParamLen,
          parameters: mappedParams,
          instance,
        };

        this.container.push(definition);
      }
    }
  }
}
