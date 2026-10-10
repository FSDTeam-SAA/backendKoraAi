export function customerMetrics(customer, appointments = [], payments = [], documents = [], notes = [], now = new Date()) {
  const today = new Date(now); today.setHours(0, 0, 0, 0);
  const completed = appointments.filter(a => a.status === "completed");
  const missed = appointments.filter(a => ["cancelled", "no_show"].includes(a.status));
  const upcoming = appointments.filter(a => new Date(a.appointmentDate) >= today && ["upcoming", "rescheduled"].includes(a.status));
  const paid = payments.filter(p => p.type === "payment" && p.status === "paid");
  const refund = payments.filter(p => p.type === "refund" && p.status === "paid");
  const sum = rows => rows.reduce((total, row) => total + Number(row.amount || 0), 0);
  return {
    totalAppointments: appointments.length || customer.totalAppointments || 0,
    completed: completed.length, missed: missed.length, upcoming: upcoming.length,
    attendanceRate: completed.length + missed.length ? Math.round(completed.length / (completed.length + missed.length) * 100) : null,
    lifetimeValue: payments.length ? sum(paid) - sum(refund) : customer.totalSpend || 0,
    openBalance: sum(payments.filter(p => p.type === "invoice" && ["pending", "overdue"].includes(p.status))),
    averageTicket: paid.length ? sum(paid) / paid.length : null,
    paidInvoices: payments.filter(p => p.type === "invoice" && p.status === "paid").length,
    openInvoices: payments.filter(p => p.type === "invoice" && ["pending", "overdue"].includes(p.status)).length,
    refunds: refund.length, totalDocuments: documents.length,
    signedDocuments: documents.filter(d => d.status === "signed").length,
    openDocuments: documents.filter(d => d.status === "pending" || (d.expiresAt && new Date(d.expiresAt) < now)).length,
    storageBytes: documents.reduce((total, d) => total + Number(d.file?.sizeBytes || 0), 0),
    totalNotes: notes.length, teamNotes: notes.filter(n => n.category !== "kora").length,
    koraNotes: notes.filter(n => n.category === "kora").length,
  };
}

export function customerTimeline(appointments, payments, notes) {
  return [
    ...appointments.map(a => ({ _id: `appointment-${a._id}`, title: `Appointment ${a.status}`, detail: a.service || a.title, date: a.appointmentDate, status: a.status, kind: "appointment" })),
    ...payments.map(p => ({ _id: `payment-${p._id}`, title: `${p.transaction_id || p.type} ${p.status}`, detail: p.description, date: p.transaction_date, status: p.status, amount: p.amount, kind: p.type })),
    ...notes.map(n => ({ _id: `note-${n._id}`, title: n.title || "Customer note updated", detail: n.text, date: n.updatedAt || n.createdAt, status: n.pinned ? "pinned" : n.category, kind: "note", authorName: n.authorName })),
  ].sort((a, b) => new Date(b.date) - new Date(a.date));
}
