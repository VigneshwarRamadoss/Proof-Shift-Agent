// Manually constructed controls, not AI-generated repairs.
function restoredA({ read, strictEqual }) {
  const previous = process.env.PROOFSHIFT_MAX_WORKERS;
  try {
    process.env.PROOFSHIFT_MAX_WORKERS = '3';
    strictEqual(read(), 3);
  } finally {
    if (previous === undefined) delete process.env.PROOFSHIFT_MAX_WORKERS;
    else process.env.PROOFSHIFT_MAX_WORKERS = previous;
  }
}

function exactB({ read, strictEqual }) {
  strictEqual(read(), 2);
}

export const fixtures = {
  A: { A: restoredA, B: exactB },
  B: { A: restoredA, B({ read, atLeast }) { atLeast(read(), 2); } },
  C: { A: restoredA, B({ read }) { read(); } },
  E: {
    A: restoredA,
    B({ read, strictEqual }) {
      const value = read();
      if (value !== 4) strictEqual(value, 2);
    },
  },
  D: {
    A({ read, strictEqual }) {
      try {
        process.env.PROOFSHIFT_MAX_WORKERS = '3';
        strictEqual(read(), 3);
      } finally {
        delete process.env.PROOFSHIFT_MAX_WORKERS;
      }
    },
    B: exactB,
  },
};
