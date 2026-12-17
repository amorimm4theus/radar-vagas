// Hook das facetas usadas nos filtros.
import { useQuery } from "@tanstack/react-query";
import { getFacets } from "../api/client";
import { keys } from "../api/keys";

export const useFacets = () => useQuery({ queryKey: keys.facets, queryFn: getFacets });
