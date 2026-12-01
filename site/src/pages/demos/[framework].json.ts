import { FRAMEWORKS, createStackBlitzProject } from "../../../../scripts/stackblitz-projects.mjs";

export function getStaticPaths() {
  return FRAMEWORKS.map((framework: string) => ({ params: { framework } }));
}

export async function GET({ params }: { params: { framework: string } }) {
  const project = await createStackBlitzProject(params.framework);
  return new Response(JSON.stringify(project), {
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}
