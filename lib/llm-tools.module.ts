import { Module, type Provider } from "@nestjs/common";
import { DiscoveryModule } from "@nestjs/core";
import { LlmToolsService } from "./llm-tools.service";
import { MAPPED_TOOLS_TOKEN, MODULE_CONFIG_TOKEN, TOOL_CONTAINER_TOKEN } from "./constants";
import { LlmToolsLoader } from "./llm-tools.loader";

export interface LlmToolsModuleOptions {
  /**
   * Prefix tool name with class name
   * @default true
   */
  prefixClassName?: boolean;
  /**
   * Separator between class name and method name when `prefixClassName` is true.
   * Defaults to `"_"` for OpenAI / Anthropic tool name compatibility (`^[a-zA-Z0-9_-]{1,64}$`).
   * @default "_"
   */
  nameSeparator?: string;
}

@Module({})
export class LlmToolsModule {
  // Fresh instances per forRoot() call so multiple apps in one process don't share tool state
  private static createStateProviders(): Provider[] {
    return [
      {
        provide: TOOL_CONTAINER_TOKEN,
        useValue: [],
      },
      {
        provide: MAPPED_TOOLS_TOKEN,
        useValue: {},
      },
    ];
  }

  static forRoot(options?: LlmToolsModuleOptions) {
    const resolvedOptions: Required<LlmToolsModuleOptions> = {
      prefixClassName: true,
      nameSeparator: "_",
      ...options,
    };

    return {
      module: LlmToolsModule,
      imports: [DiscoveryModule],
      providers: [
        ...this.createStateProviders(),
        { provide: MODULE_CONFIG_TOKEN, useValue: resolvedOptions },
        LlmToolsLoader,
        LlmToolsService,
      ],
      global: true,
      exports: [LlmToolsService, TOOL_CONTAINER_TOKEN],
    };
  }
}
