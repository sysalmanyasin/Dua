// Await a Supabase query and give back its data, or throw its error. Every module's data layer uses this one helper, so
// "an error from the database is an exception" means the same thing everywhere.
export const one = async (query) => {
  const { data, error } = await query;
  if (error) throw error;
  return data;
};
