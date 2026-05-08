"use client";

import { useState, useEffect } from "react";

type Stats = {
  counts: {
    pending: number;
    running: number;
    completed: number;
    failed: number;
    total: number;
    scheduledRetry: number;
  };
  recentFailures: Array<{
    id: string;
    title: string;
    errorMessage: string | null;
    updatedAt: string;
  }>;
};

export function StatsCards({ refreshKey = 0 }: { refreshKey?: number }) {
  const [stats, setStats] = useState<Stats | null>(null);

  useEffect(() => {
    fetch("/api/stats")
      .then((res) => res.json())
      .then(setStats);
  }, [refreshKey]);

  if (!stats) {
    return <div className="text-gray-400 text-sm">Loading stats...</div>;
  }

  const cards = [
    { label: "Total", value: stats.counts.total, color: "text-gray-900", sub: null },
    { label: "Pending", value: stats.counts.pending, color: "text-yellow-600", sub: null },
    { label: "Running", value: stats.counts.running, color: "text-blue-600", sub: null },
    { label: "Completed", value: stats.counts.completed, color: "text-green-600", sub: null },
    {
      label: "Failed",
      value: stats.counts.failed,
      color: "text-red-600",
      sub:
        stats.counts.scheduledRetry > 0
          ? `${stats.counts.scheduledRetry} scheduled for retry`
          : null,
    },
  ];

  return (
    <div>
      <div className="grid grid-cols-5 gap-4 mb-6">
        {cards.map((card) => (
          <div key={card.label} className="bg-white border rounded-lg p-4">
            <div className="text-sm text-gray-500">{card.label}</div>
            <div className={`text-2xl font-bold mt-1 ${card.color}`}>
              {card.value}
            </div>
            {card.sub && (
              <div className="text-xs text-gray-500 mt-1">{card.sub}</div>
            )}
          </div>
        ))}
      </div>

      {stats.recentFailures.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          <h3 className="text-sm font-medium text-red-800 mb-2">
            Recent Failures
          </h3>
          <ul className="space-y-1">
            {stats.recentFailures.map((failure) => (
              <li key={failure.id} className="text-sm text-red-700">
                <span className="font-medium">{failure.title}</span>
                {failure.errorMessage && (
                  <span className="text-red-500"> — {failure.errorMessage}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
