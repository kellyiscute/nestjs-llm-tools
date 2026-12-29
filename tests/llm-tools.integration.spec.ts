/* eslint-disable prettier/prettier */
import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import {
  Controller,
  Inject,
  Injectable,
  Module,
  Scope,
  type INestApplication,
  type OnApplicationBootstrap,
} from "@nestjs/common";
import { Test } from "@nestjs/testing";
import z from "zod";
import Ajv from "ajv";
import {
  LlmTool,
  LlmToolsModule,
  LlmToolsService,
  TOOL_CONTAINER_TOKEN,
  ToolParam,
  type LlmToolDefinition,
} from "../index";

@Injectable()
class WeatherService {
  private readonly defaultUnits = "fahrenheit";

  @LlmTool("Get the current weather for a specific location")
  getWeather(
    @ToolParam({ description: "The city and state, e.g., San Francisco, CA" })
    location: string,
    @ToolParam({ type: z.enum(["celsius", "fahrenheit"]), description: "Temperature unit" })
    units: string,
  ) {
    return { location, temperature: 72, units: units ?? this.defaultUnits };
  }

  notATool() {
    return "should not be registered";
  }
}

@Injectable()
class UserService {
  @LlmTool("Get the current user's greeting")
  greet(user: { name: string }, @ToolParam() greeting: string) {
    return `${greeting}, ${user.name}!`;
  }
}

@Controller()
class MathController {
  @LlmTool("Add two numbers")
  add(@ToolParam() a: number, @ToolParam() b: number) {
    return a + b;
  }
}

@Module({
  providers: [WeatherService, UserService],
  controllers: [MathController],
})
class FeatureModule { }

describe("LlmToolsModule (integration)", () => {
  let app: INestApplication;
  let service: LlmToolsService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmToolsModule.forRoot(), FeatureModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    service = app.get(LlmToolsService);
  });

  afterAll(async () => {
    await app.close();
  });

  it("should discover tools from providers and controllers in other modules", () => {
    const names = service.getTools().map((t) => t.name);
    expect(names).toHaveLength(3);
    expect(names).toEqual(
      expect.arrayContaining([
        "WeatherService_getWeather",
        "UserService_greet",
        "MathController_add",
      ]),
    );
  });

  it("should not register methods without @LlmTool", () => {
    const names = service.getTools().map((t) => t.name);
    expect(names).not.toContain("WeatherService_notATool");
  });

  it("should expose descriptions and inferred params", () => {
    const tool = service.getTools().find((t) => t.name === "MathController_add");
    expect(tool?.description).toBe("Add two numbers");
    expect(tool?.parameters[0]).toMatchObject({ name: "a", type: "number" });
    expect(tool?.parameters[1]).toMatchObject({ name: "b", type: "number" });
  });

  it("should produce valid OpenAI tool definitions", () => {
    const tools = service.getOpenAiTools();
    const weather = tools.find((t) => t.function.name === "WeatherService_getWeather");

    expect(weather?.function.parameters).toEqual({
      type: "object",
      properties: {
        location: { type: "string", description: "The city and state, e.g., San Francisco, CA" },
        units: expect.objectContaining({ type: "string", enum: ["celsius", "fahrenheit"] }),
      },
      required: ["location", "units"],
      additionalProperties: false,
    });

    const ajv = new Ajv();
    for (const tool of tools) {
      expect(tool.function.name).toMatch(/^[a-zA-Z0-9_-]{1,64}$/);
      expect(ajv.validateSchema(tool.function.parameters!)).toBe(true);
    }
  });

  it("should call a provider tool bound to the real instance", () => {
    const result = service.callTool("WeatherService_getWeather", {
      units: "celsius",
      location: "San Francisco, CA",
    });
    expect(result).toEqual({ location: "San Francisco, CA", temperature: 72, units: "celsius" });

    const withDefault = service.callTool("WeatherService_getWeather", { location: "Paris" });
    expect(withDefault).toEqual({ location: "Paris", temperature: 72, units: "fahrenheit" });
  });

  it("should call a controller tool", () => {
    expect(service.callTool("MathController_add", { a: 2, b: 3 })).toBe(5);
  });

  it("should combine LLM params with injected params", () => {
    const result = service.callTool(
      "UserService_greet",
      { greeting: "Hello" },
      { 0: { name: "Ada" } },
    );
    expect(result).toBe("Hello, Ada!");
  });

  it("should reject unknown tools and params", () => {
    expect(() => service.callTool("MathController_subtract", {})).toThrow(
      "No llm tool with name \"MathController_subtract\" found.",
    );
    expect(() => service.callTool("MathController_add", { c: 1 })).toThrow(
      "Unable to inject param with name \"c\" for tool \"MathController_add\": No definition found.",
    );
  });
});

describe("LlmToolsModule (integration, prefixClassName: false)", () => {
  let app: INestApplication;
  let service: LlmToolsService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmToolsModule.forRoot({ prefixClassName: false }), FeatureModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    service = app.get(LlmToolsService);
  });

  afterAll(async () => {
    await app.close();
  });

  it("should register tools by method name only", () => {
    const names = service.getTools().map((t) => t.name);
    expect(names).toHaveLength(3);
    expect(names).toEqual(expect.arrayContaining(["getWeather", "greet", "add"]));
  });

  it("should call tools by unprefixed name", () => {
    expect(service.callTool("add", { a: 10, b: 5 })).toBe(15);
  });
});

describe("LlmToolsModule (integration, custom nameSeparator)", () => {
  let app: INestApplication;
  let service: LlmToolsService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmToolsModule.forRoot({ nameSeparator: "." }), FeatureModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    service = app.get(LlmToolsService);
  });

  afterAll(async () => {
    await app.close();
  });

  it("should register tools using the configured separator", () => {
    const names = service.getTools().map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "WeatherService.getWeather",
        "UserService.greet",
        "MathController.add",
      ]),
    );
  });

  it("should call tools using the configured separator", () => {
    expect(service.callTool("MathController.add", { a: 3, b: 4 })).toBe(7);
  });
});

describe("LlmToolsModule (schema, discovery & safety)", () => {
  const sharedParamOption = { description: "Value to double" };
  let seenInBootstrap: string[] = [];

  @Injectable()
  class HealthService {
    @LlmTool("Check service health")
    ping() {
      return "pong";
    }
  }

  @Injectable()
  class SearchService {
    @LlmTool("Search records")
    search(
      @ToolParam({ description: "Search query" }) query: string,
      @ToolParam({
        type: z.enum(["asc", "desc"]).optional(),
        description: "Sort order",
      })
      order?: "asc" | "desc",
      @ToolParam({
        type: z.number().int().default(10),
        description: "Maximum results",
      })
      limit?: number,
    ) {
      return { query, order, limit };
    }
  }

  @Injectable()
  class CalcService {
    @LlmTool("Double a number")
    double(@ToolParam(sharedParamOption) value: number) {
      return value * 2;
    }
  }

  @Injectable({ scope: Scope.REQUEST })
  class UnrelatedRequestService {
    helper() {
      return "ok";
    }
  }

  @Injectable()
  class BootstrapConsumerService implements OnApplicationBootstrap {
    constructor(
      @Inject(TOOL_CONTAINER_TOKEN)
      readonly container: LlmToolDefinition[],
      private readonly toolsService: LlmToolsService,
    ) { }

    onApplicationBootstrap() {
      seenInBootstrap = this.toolsService.getTools().map((t) => t.name);
    }
  }

  let app: INestApplication;
  let service: LlmToolsService;
  let consumer: BootstrapConsumerService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmToolsModule.forRoot()],
      providers: [
        HealthService,
        SearchService,
        CalcService,
        UnrelatedRequestService,
        BootstrapConsumerService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
    service = app.get(LlmToolsService);
    consumer = app.get(BootstrapConsumerService);
  });

  afterAll(async () => {
    await app.close();
  });

  it("should discover and execute zero-parameter tools without crashing", () => {
    expect(service.callTool("HealthService_ping", {})).toBe("pong");

    const pingTool = service.getOpenAiTools().find((t) => t.function.name === "HealthService_ping");
    expect(pingTool?.function.parameters).toEqual({
      type: "object",
      properties: {},
      additionalProperties: false,
    });
    expect(new Ajv().validateSchema(pingTool!.function.parameters!)).toBe(true);
  });

  it("should omit optional/default Zod params from required and preserve @ToolParam descriptions", () => {
    const searchTool = service
      .getOpenAiTools()
      .find((t) => t.function.name === "SearchService_search");

    expect(searchTool?.function.parameters).toEqual({
      type: "object",
      properties: {
        query: { type: "string", description: "Search query" },
        order: { type: "string", enum: ["asc", "desc"], description: "Sort order" },
        limit: expect.objectContaining({
          type: "integer",
          default: 10,
          description: "Maximum results",
        }),
      },
      required: ["query"],
      additionalProperties: false,
    });
    expect(new Ajv().validateSchema(searchTool!.function.parameters!)).toBe(true);
  });

  it("should export TOOL_CONTAINER_TOKEN and finish discovery before onApplicationBootstrap", () => {
    expect(consumer.container).toHaveLength(3);
    expect(seenInBootstrap).toEqual(
      expect.arrayContaining(["HealthService_ping", "SearchService_search", "CalcService_double"]),
    );
  });

  it("should not mutate @ToolParam options and should reject prototype-pollution lookups", () => {
    expect(sharedParamOption).toEqual({ description: "Value to double" });

    expect(() => service.callTool("toString", {})).toThrow(
      "No llm tool with name \"toString\" found.",
    );
    expect(() => service.callTool("CalcService_double", { constructor: 1 })).toThrow(
      "Unable to inject param with name \"constructor\" for tool \"CalcService_double\": No definition found.",
    );
  });
});

describe("LlmToolsModule (fail-fast validation)", () => {
  async function initWithProviders(
    providers: any[],
    options?: Parameters<typeof LlmToolsModule.forRoot>[0],
  ) {
    const moduleRef = await Test.createTestingModule({
      imports: [LlmToolsModule.forRoot(options)],
      providers,
    }).compile();

    const app = moduleRef.createNestApplication();
    try {
      await app.init();
    } finally {
      await app.close();
    }
  }

  it("should fail fast on duplicate tool names", async () => {
    @Injectable()
    class FirstService {
      @LlmTool("First ping")
      ping() {
        return 1;
      }
    }

    @Injectable()
    class SecondService {
      @LlmTool("Second ping")
      ping() {
        return 2;
      }
    }

    await expect(
      initWithProviders([FirstService, SecondService], { prefixClassName: false }),
    ).rejects.toThrow("Duplicate LLM tool name \"ping\".");
  });

  it("should fail fast for request-scoped tool providers", async () => {
    @Injectable({ scope: Scope.REQUEST })
    class RequestToolService {
      @LlmTool("Request scoped tool")
      run() {
        return "nope";
      }
    }

    await expect(initWithProviders([RequestToolService])).rejects.toThrow(/static dependency tree/);
  });

  it("should fail fast for transient tool providers", async () => {
    @Injectable({ scope: Scope.TRANSIENT })
    class TransientToolService {
      @LlmTool("Transient scoped tool")
      run() {
        return "nope";
      }
    }

    await expect(initWithProviders([TransientToolService])).rejects.toThrow(
      /static dependency tree/,
    );
  });
});
