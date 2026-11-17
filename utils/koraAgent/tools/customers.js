// Port of KoraAI/tools/customers.py
import { defineTool, fmtDate, asList, asObj, show, upper } from "../toolkit.js";

const titleCase = (key) =>
  String(key)
    .replace(/[_-]/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/\b\w/g, (c) => c.toUpperCase());

// Customer model stores `phone` and `location` (python used phoneNumber / address)
const cPhone = (c) => c.phone || c.phoneNumber || "N/A";
const cAddress = (c) => c.location || c.address || "N/A";

// Map python-style import keys onto the fields the controller whitelists
const normalizeImport = (c) => {
  if (!c || typeof c !== "object") return c;
  const { phoneNumber, address, ...rest } = c;
  return {
    ...rest,
    ...(rest.phone === undefined && phoneNumber !== undefined ? { phone: phoneNumber } : {}),
    ...(rest.location === undefined && address !== undefined ? { location: address } : {}),
  };
};

export const makeCustomerTools = ({ api }) => [
  defineTool(
    "get_customer_stats",
    `Get customer statistics — total customers, new this month, retention rate, etc.
No input needed. Use for 'customer overview', 'how many customers do I have', 'customer stats', 'client numbers'.`,
    {},
    async () => {
      const res = await api.get("/customers/stats");
      if (res.error) return `Could not fetch customer stats: ${res.error}`;
      const data = asObj(res);
      const lines = [];
      for (const [key, val] of Object.entries(data)) {
        const label = titleCase(key);
        if (["number", "string", "boolean"].includes(typeof val)) lines.push(`  • ${label}: ${val}`);
        else if (val && typeof val === "object" && !Array.isArray(val)) {
          lines.push(`  ${label}:`);
          for (const [k2, v2] of Object.entries(val)) lines.push(`    - ${k2}: ${show(v2)}`);
        }
      }
      return "Customer Statistics:\n" + (lines.length ? lines.join("\n") : JSON.stringify(data).slice(0, 500));
    }
  ),

  defineTool(
    "search_customers",
    `Search customers by name, email, or phone number.
Input: query — search term e.g. 'John', 'alice@example.com', '+880'.
Use for 'find customer John', 'search for Alice', 'look up customer by email'.`,
    { query: { required: true } },
    async ({ query }) => {
      // fixed: python used GET /customers?q= (q is ignored there); search lives at /customers/search?q= (min 2 chars)
      const res = await api.get("/customers/search", { q: query });
      if (res.error) return `Search failed: ${res.error}`;
      const customers = asList(res, "customers");
      if (!customers.length) return `No customers found matching '${query}'.`;
      const lines = customers.map(
        (c, i) => `  ${i + 1}. ${c.name || "N/A"} | Email: ${c.email || "N/A"} | Phone: ${cPhone(c)} | ID: ${c._id || "N/A"}`
      );
      return `Search results for '${query}' (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_all_customers",
    `List all customers of the business.
Inputs: page (default 1), limit (default 20).
Use for 'list customers', 'show all clients', 'customer list'.`,
    { page: { default: "1" }, limit: { default: "20" } },
    async ({ page, limit }) => {
      const res = await api.get("/customers", { page, limit });
      if (res.error) return `Could not fetch customers: ${res.error}`;
      const customers = asList(res, "customers");
      if (!customers.length) return "No customers found.";
      const lines = customers.map(
        (c, i) =>
          `${i + 1}. ${c.name || "N/A"} | Email: ${c.email || "N/A"} | Phone: ${cPhone(c)}` +
          ` | Address: ${cAddress(c)} | Since: ${fmtDate(c.createdAt)} | ID: ${c._id || "N/A"}`
      );
      return `Customers (${lines.length} found):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "get_customer_by_id",
    "Get full profile of one customer.\nInput: customer_id — MongoDB _id.",
    { customer_id: { required: true } },
    async ({ customer_id }) => {
      const res = await api.get(`/customers/${customer_id}`);
      if (res.error) return `Could not fetch customer: ${res.error}`;
      const c = asObj(res);
      return (
        `Customer Details:\n` +
        `  Name    : ${c.name || "N/A"}\n` +
        `  Email   : ${c.email || "N/A"}\n` +
        `  Phone   : ${cPhone(c)}\n` +
        `  Address : ${cAddress(c)}\n` +
        `  Status  : ${upper(c.status)}\n` +
        `  Since   : ${fmtDate(c.createdAt)}\n` +
        `  ID      : ${c._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "create_customer",
    `Add a new customer to the business.
Inputs:
  name    — customer full name (required)
  email   — email address (optional)
  phone   — phone number (optional)
  address — physical address (optional)`,
    { name: { required: true }, email: { default: "" }, phone: { default: "" }, address: { default: "" } },
    async ({ name, email, phone, address }) => {
      // fixed: python sent phoneNumber/address; controller whitelists phone/location
      const body = { name };
      if (email) body.email = email;
      if (phone) body.phone = phone;
      if (address) body.location = address;
      const res = await api.post("/customers", body);
      if (res.error) return `Failed to create customer: ${res.error}`;
      const data = asObj(res);
      return (
        `Customer created!\n` +
        `  Name    : ${name}\n` +
        `  Email   : ${email || "Not provided"}\n` +
        `  Phone   : ${phone || "Not provided"}\n` +
        `  Address : ${address || "Not provided"}\n` +
        `  ID      : ${data._id || "N/A"}`
      );
    }
  ),

  defineTool(
    "update_customer",
    `Update an existing customer's details.
Input: customer_id (required). Then any of: name, email, phone, address.
Only provide the fields you want to change.`,
    {
      customer_id: { required: true },
      name: { default: "" },
      email: { default: "" },
      phone: { default: "" },
      address: { default: "" },
    },
    async ({ customer_id, name, email, phone, address }) => {
      // fixed: phoneNumber → phone, address → location (controller whitelist)
      const body = {};
      if (name) body.name = name;
      if (email) body.email = email;
      if (phone) body.phone = phone;
      if (address) body.location = address;
      if (!Object.keys(body).length) return "Please provide at least one field to update.";
      const res = await api.put(`/customers/${customer_id}`, body);
      if (res.error) return `Failed to update customer: ${res.error}`;
      return `Customer ${customer_id} updated.\nFields changed: ${Object.keys(body).join(", ")}`;
    }
  ),

  defineTool(
    "delete_customer",
    "Delete a customer permanently. ALWAYS confirm before calling.\nInput: customer_id.",
    { customer_id: { required: true } },
    async ({ customer_id }) => {
      const res = await api.del(`/customers/${customer_id}`);
      if (res.error) return `Failed to delete customer: ${res.error}`;
      // backend soft-deletes: status → inactive, history retained
      return `Customer ${customer_id} has been removed (archived as INACTIVE; their history is retained).`;
    }
  ),

  defineTool(
    "get_customer_history",
    `Get appointment and transaction history for a specific customer.
Input: customer_id — MongoDB _id.
Use for 'customer history', 'what services has this client had', 'customer visits'.`,
    { customer_id: { required: true } },
    async ({ customer_id }) => {
      const res = await api.get(`/customers/${customer_id}/history`);
      if (res.error) return `Could not fetch customer history: ${res.error}`;
      const data = res?.data ?? res;
      if (!data || (Array.isArray(data) && !data.length)) return `No history found for customer ${customer_id}.`;
      // controller returns { customer, appointments:{items}, invoices:{items} } — merge into records
      let records;
      if (Array.isArray(data)) records = data;
      else {
        const appts = (data.appointments?.items || []).map((a) => ({
          date: a.appointmentDate || a.createdAt,
          type: `appointment${a.employee ? ` with ${show(a.employee)}` : ""}${a.startTime ? ` @ ${a.startTime}` : ""}`,
          amount: a.price ?? a.amount,
          status: a.status,
          notes: a.bookingNotes ?? a.notes,
        }));
        const invs = (data.invoices?.items || []).map((v) => ({
          date: v.transaction_date || v.createdAt,
          type: v.type || "invoice",
          amount: v.amount,
          status: v.status,
          notes: v.description,
        }));
        records = [...appts, ...invs].sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
      }
      if (!records.length) return `No history records found for customer ${customer_id}.`;
      const lines = records.map(
        (r, i) =>
          `  ${i + 1}. Date: ${fmtDate(r.date || r.createdAt)} | Type: ${r.type || "N/A"} | Amount: ${r.amount ?? "N/A"}` +
          ` | Status: ${upper(r.status)} | Notes: ${r.notes || r.bookingNotes || "None"}`
      );
      return `History for customer ${customer_id} (${lines.length} records):\n` + lines.join("\n");
    }
  ),

  defineTool(
    "import_customers",
    `Bulk import multiple customers at once.
Input: customers_json — a JSON array string of customer objects.
Example: '[{"name": "Alice", "email": "alice@example.com", "phoneNumber": "+8801700000000"}]'`,
    { customers_json: { required: true } },
    async ({ customers_json }) => {
      let customers;
      try {
        customers = typeof customers_json === "string" ? JSON.parse(customers_json) : customers_json;
      } catch {
        return "Invalid JSON. Please provide a valid JSON array of customer objects.";
      }
      if (!Array.isArray(customers)) return "Invalid JSON. Please provide a valid JSON array of customer objects.";
      const res = await api.post("/customers/import", { customers: customers.map(normalizeImport) });
      if (res.error) return `Failed to import customers: ${res.error}`;
      const data = asObj(res);
      const created = data.imported ?? data.created ?? customers.length;
      const skipped = Array.isArray(data.skipped) ? data.skipped : [];
      return (
        `Customer import complete!\n  Customers imported: ${created}` +
        (skipped.length ? `\n  Skipped: ${skipped.length} (${skipped.map((s) => `#${s.index}: ${s.reason}`).join("; ")})` : "")
      );
    }
  ),
];
