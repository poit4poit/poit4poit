// Typed RPC client. Types come straight from `server/src/actions.ts` — no
// codegen. `createActionClient` returns a proxy that POSTs `{action, args}`
// to `./actions` and returns the typed response.
//
// 임시 테스터 모드(?test=1 또는 계정 탭에서 켬)에서는 같은 액션을
// 서버 대신 이 브라우저 저장소(testMode.ts)로 처리한다. 화면 코드는 그대로다.

import type { Actions } from "../../server/src/actions";
import { createActionClient } from "@hatch/space-sdk/client";
import { isTestMode, testHandlers } from "./testMode";

const serverApi = createActionClient<typeof Actions>();

export const api = new Proxy(serverApi, {
  get(target, prop, receiver) {
    if (typeof prop === "string" && isTestMode()) {
      const handler = testHandlers[prop];
      if (handler) return handler;
      // 테스트 모드에서는 서버로 절대 새지 않게, 없는 액션은 막는다.
      return async () => {
        throw new Error("테스트 모드에서는 아직 쓸 수 없는 기능입니다.");
      };
    }
    return Reflect.get(target, prop, receiver);
  },
});

export type { ApiRequest, ApiResponse } from "@hatch/space-sdk/client";
