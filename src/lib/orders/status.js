// Order statuses are fixed by the database CHECK constraint on orders.status:
//   pending, confirmed, processing, completed, cancelled
// No other status may be invented. Changing an order's status never touches its invoice or payments:
// "completed" does not mean "paid", and "cancelled" does not void an invoice.
export const ORDER_STATUSES = ["pending", "confirmed", "processing", "completed", "cancelled"];

export const STATUS_LABEL = { pending: "Pending", confirmed: "Confirmed", processing: "Processing", completed: "Completed", cancelled: "Cancelled" };

// Allowed moves. Normal flow goes forward (steps may be skipped); a mistaken move can be stepped back
// one stage; completed orders can only be reopened to processing; cancelled orders can only be restored
// to pending.
export const TRANSITIONS = {
  pending: ["confirmed", "processing", "completed", "cancelled"],
  confirmed: ["pending", "processing", "completed", "cancelled"],
  processing: ["confirmed", "completed", "cancelled"],
  completed: ["processing"],
  cancelled: ["pending"],
};

export const allowedNext = (from) => TRANSITIONS[from] ?? [];
export const canTransition = (from, to) => allowedNext(from).includes(to);

/** Moves that need an explicit confirmation (the API requires confirm: true; the UI always asks). */
export const needsConfirmation = (from, to) => to === "cancelled" || from === "completed" || from === "cancelled";
