import { load } from "@/lib/api";
import type { Home, Me } from "@/lib/types";
import { HomeView } from "./home-view";

export default async function HomePage() {
  const [me, data] = await Promise.all([load<Me>("/auth/me"), load<Home>("/home")]);
  return <HomeView me={me} data={data} />;
}
