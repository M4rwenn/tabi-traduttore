declare module "../../cursor/identity.js" {
  export function requireIdentity(request: Request): Promise<
    | Response
    | {
        verified: true;
        sub: string;
        kind: "person" | "key";
        name: string;
        email: string;
      }
  >;
}
