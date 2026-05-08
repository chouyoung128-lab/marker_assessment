import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

// Priority ranks (kept inline so seed.ts is self-contained for prisma db seed):
// 3=critical, 2=high, 1=normal, 0=low
const CRITICAL = 3;
const HIGH = 2;
const NORMAL = 1;
const LOW = 0;

async function main() {
  // Clear existing data
  await prisma.jobAttempt.deleteMany();
  await prisma.job.deleteMany();

  const jobs = [
    {
      title: "Process Q3 Financial Report",
      description: "Extract tables and key figures from the Q3 financial PDF",
      status: "completed",
      priority: HIGH,
      documentUrl: "https://docs.example.com/q3-report.pdf",
      claimedBy: "worker-1",
      claimedAt: new Date("2024-01-15T10:00:00Z"),
      completedAt: new Date("2024-01-15T10:02:30Z"),
    },
    {
      title: "Analyze Customer Survey Results",
      description: "Parse survey responses and generate summary statistics",
      status: "completed",
      priority: NORMAL,
      documentUrl: "https://docs.example.com/survey-2024.csv",
      claimedBy: "worker-2",
      claimedAt: new Date("2024-01-15T11:00:00Z"),
      completedAt: new Date("2024-01-15T11:05:00Z"),
    },
    {
      title: "OCR Scanned Invoices Batch #47",
      description: "Run OCR on 150 scanned invoice images",
      status: "failed",
      priority: NORMAL,
      documentUrl: "https://docs.example.com/invoices-47.zip",
      claimedBy: "worker-1",
      claimedAt: new Date("2024-01-16T09:00:00Z"),
      errorMessage: "OCR engine timeout after 300s — batch too large",
    },
    {
      title: "Translate Product Manual to Spanish",
      description: "Translate the 40-page product manual from English to Spanish",
      status: "running",
      priority: LOW,
      documentUrl: "https://docs.example.com/manual-en.pdf",
      claimedBy: "worker-3",
      claimedAt: new Date("2024-01-16T14:00:00Z"),
    },
    {
      title: "Extract Compliance Clauses",
      description: "Identify and extract all compliance-related clauses from vendor contracts",
      status: "pending",
      priority: CRITICAL,
      documentUrl: "https://docs.example.com/contracts-2024.zip",
    },
    {
      title: "Summarize Board Meeting Minutes",
      description: "Generate executive summary of January board meeting",
      status: "pending",
      priority: HIGH,
      documentUrl: "https://docs.example.com/board-jan.docx",
    },
    {
      title: "Classify Support Tickets",
      description: "Auto-classify 500 support tickets by category and priority",
      status: "pending",
      priority: NORMAL,
      documentUrl: "https://docs.example.com/tickets-export.json",
    },
    {
      title: "Redact PII from Legal Documents",
      description: "Find and redact personal information from discovery documents",
      status: "failed",
      priority: CRITICAL,
      documentUrl: "https://docs.example.com/legal-discovery.zip",
      claimedBy: "worker-2",
      claimedAt: new Date("2024-01-14T16:00:00Z"),
      errorMessage: "Unsupported file format in archive: .tiff",
    },
    {
      title: "Generate Data Dictionary",
      description: "Analyze database schema export and produce a human-readable data dictionary",
      status: "completed",
      priority: LOW,
      documentUrl: "https://docs.example.com/schema-dump.sql",
      claimedBy: "worker-1",
      claimedAt: new Date("2024-01-13T08:00:00Z"),
      completedAt: new Date("2024-01-13T08:01:15Z"),
    },
    {
      title: "Process Insurance Claims Batch",
      description: "Extract structured data from 200 insurance claim forms",
      status: "pending",
      priority: NORMAL,
      documentUrl: "https://docs.example.com/claims-batch-12.pdf",
    },
  ];

  for (const job of jobs) {
    await prisma.job.create({ data: job });
  }

  console.log(`Seeded ${jobs.length} jobs`);
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
