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
    options = { prefixClassName: true, ...options };

    return {
      module: LlmToolsModule,
      imports: [DiscoveryModule],
      providers: [
        ...this.createStateProviders(),
        { provide: MODULE_CONFIG_TOKEN, useValue: options },
        LlmToolsLoader,
        LlmToolsService,
      ],
      global: true,
      exports: [LlmToolsService],
    };
  }
}
