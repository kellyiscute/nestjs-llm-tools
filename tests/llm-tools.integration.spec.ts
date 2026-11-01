/* eslint-disable prettier/prettier */
import { describe, it, expect, beforeAll, afterAll } from "@jest/globals";
import { Controller, Injectable, Module, type INestApplication } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import z from "zod";
import Ajv from "ajv";
import { LlmTool, LlmToolsModule, LlmToolsService, ToolParam } from "../index";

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
class FeatureModule {}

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
        "WeatherService.getWeather",
        "UserService.greet",
        "MathController.add",
      ]),
    );
  });

  it("should not register methods without @LlmTool", () => {
    const names = service.getTools().map((t) => t.name);
    expect(names).not.toContain("WeatherService.notATool");
  });

  it("should expose descriptions and inferred params", () => {
    const tool = service.getTools().find((t) => t.name === "MathController.add");
    expect(tool?.description).toBe("Add two numbers");
    expect(tool?.parameters[0]).toMatchObject({ name: "a", type: "number" });
    expect(tool?.parameters[1]).toMatchObject({ name: "b", type: "number" });
  });

  it("should produce valid OpenAI tool definitions", () => {
    const tools = service.getOpenAiTools();
    const weather = tools.find((t) => t.function.name === "WeatherService.getWeather");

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
      expect(ajv.validateSchema(tool.function.parameters!)).toBe(true);
    }
  });

  it("should call a provider tool bound to the real instance", () => {
    const result = service.callTool("WeatherService.getWeather", {
      units: "celsius",
      location: "San Francisco, CA",
    });
    expect(result).toEqual({ location: "San Francisco, CA", temperature: 72, units: "celsius" });

    const withDefault = service.callTool("WeatherService.getWeather", { location: "Paris" });
    expect(withDefault).toEqual({ location: "Paris", temperature: 72, units: "fahrenheit" });
  });

  it("should call a controller tool", () => {
    expect(service.callTool("MathController.add", { a: 2, b: 3 })).toBe(5);
  });

  it("should combine LLM params with injected params", () => {
    const result = service.callTool(
      "UserService.greet",
      { greeting: "Hello" },
      { 0: { name: "Ada" } },
    );
    expect(result).toBe("Hello, Ada!");
  });

  it("should reject unknown tools and params", () => {
    expect(() => service.callTool("MathController.subtract", {})).toThrow(
      "No llm tool with name \"MathController.subtract\" found.",
    );
    expect(() => service.callTool("MathController.add", { c: 1 })).toThrow(
      "Unable to inject param with name \"c\" for tool \"MathController.add\": No definition found.",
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
