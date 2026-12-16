import { formatClassCohortName, formatCohortName } from '../rules/academicPlanning';

export const MAK_COCIS_SOURCE_URL =
  'https://cocis.mak.ac.ug/academics/academic-programs/undergraduate-programs/';

export const MAK_COCIS_VERIFIED_DATE = '2026-12-16';

export const DEFAULT_COCIS_STREAMS = ['Day', 'Evening'] as const;

export interface CocisTermDefinition {
  semesterNumber: 1 | 2;
  name: string;
  startDate: string;
  endDate: string;
}

export const MAK_2026_2027_CALENDAR = {
  academicYearName: '2026/2027',
  startYear: 2026,
  endYear: 2027,
  startDate: '2026-08-08T00:00:00.000Z',
  endDate: '2027-05-16T23:59:59.000Z',
  terms: [
    {
      semesterNumber: 1 as const,
      name: 'Semester 1 2026/2027',
      startDate: '2026-08-08T00:00:00.000Z',
      endDate: '2026-12-05T23:59:59.000Z',
    },
    {
      semesterNumber: 2 as const,
      name: 'Semester 2 2026/2027',
      startDate: '2027-01-16T00:00:00.000Z',
      endDate: '2027-05-16T23:59:59.000Z',
    },
  ] satisfies readonly CocisTermDefinition[],
};

export type CocisSchoolCode = 'SCIT' | 'EASLIS';

export type CocisCurriculumStatus = 'VERIFIED_OFFICIAL' | 'PENDING_OFFICIAL_UNITS';

export interface CocisCurriculumUnitEntry {
  code: string;
  title: string;
  studyYear: number;
  semesterNumber: 1 | 2;
  isElective?: boolean;
}

export interface CocisProgramDefinition {
  code: 'BSCS' | 'BIST' | 'BSSE' | 'BLIS' | 'BRAM';
  name: string;
  school: CocisSchoolCode;
  durationYears: number;
  defaultStreams: readonly string[];
  planName: string;
  curriculumStatus: CocisCurriculumStatus;
  pendingReason?: string;
  entries: readonly CocisCurriculumUnitEntry[];
}

export interface CocisActiveCohortRecord {
  programCode: CocisProgramDefinition['code'];
  intakeYear: number;
  stream: string;
  studyYear: number;
  durationYears: number;
  cohortName: string;
  classCohortName: string;
  curriculumStatus: CocisCurriculumStatus;
}

export const MAK_COCIS_PROGRAMS: readonly CocisProgramDefinition[] = [
  {
    code: 'BSCS',
    name: 'Bachelor of Science in Computer Science',
    school: 'SCIT',
    durationYears: 3,
    defaultStreams: DEFAULT_COCIS_STREAMS,
    planName: 'BSCS Official Undergraduate Curriculum',
    curriculumStatus: 'VERIFIED_OFFICIAL',
    entries: [
      // Year 1 Semester I
      { code: 'CSK 1101', title: 'Communication Skills', studyYear: 1, semesterNumber: 1 },
      { code: 'CSC 1102', title: 'Structured & Object-Oriented Programming', studyYear: 1, semesterNumber: 1 },
      { code: 'CSC 1103', title: 'Computer Organization & Architecture', studyYear: 1, semesterNumber: 1 },
      { code: 'CSC 1105', title: 'Mathematics for Computer Science', studyYear: 1, semesterNumber: 1 },
      { code: 'CSC 1106', title: 'Digital Innovation & Computational Thinking', studyYear: 1, semesterNumber: 1 },
      // Year 1 Semester II
      { code: 'CSC 1200', title: 'Operating Systems', studyYear: 1, semesterNumber: 2 },
      { code: 'CSC 1201', title: 'Probability & Statistics', studyYear: 1, semesterNumber: 2 },
      { code: 'CSC 1206', title: 'Software Development Project', studyYear: 1, semesterNumber: 2 },
      { code: 'IST 1204', title: 'Systems Analysis and Design', studyYear: 1, semesterNumber: 2 },
      { code: 'CSC 1207', title: 'Data Structures and Algorithms', studyYear: 1, semesterNumber: 2 },
      // Year 2 Semester I
      { code: 'CSC 2105', title: 'Discrete Mathematics', studyYear: 2, semesterNumber: 1 },
      { code: 'BSE 2106', title: 'Computer Networks', studyYear: 2, semesterNumber: 1 },
      { code: 'CSC 2107', title: 'Database Management Systems', studyYear: 2, semesterNumber: 1 },
      { code: 'CSC 2114', title: 'Artificial Intelligence', studyYear: 2, semesterNumber: 1 },
      { code: 'CSC 2118', title: 'Embedded and Real-time Systems', studyYear: 2, semesterNumber: 1 },
      // Year 2 Semester II
      { code: 'IST 2203', title: 'Research Methodology', studyYear: 2, semesterNumber: 2 },
      { code: 'CSC 2201', title: 'Introduction to Machine Learning', studyYear: 2, semesterNumber: 2 },
      { code: 'CSC 2202', title: 'Cloud Computing', studyYear: 2, semesterNumber: 2 },
      { code: 'CSC 2210', title: 'Automata, Complexity & Computability', studyYear: 2, semesterNumber: 2 },
      { code: 'CSC 2207', title: 'Robotics', studyYear: 2, semesterNumber: 2, isElective: true },
      { code: 'CSC 2208', title: 'Software Quality and Verification', studyYear: 2, semesterNumber: 2, isElective: true },
      { code: 'CSC 2218', title: 'Software Construction', studyYear: 2, semesterNumber: 2, isElective: true },
      // Year 3 Semester I
      { code: 'BAM 2102', title: 'Entrepreneurship Principles', studyYear: 3, semesterNumber: 1 },
      { code: 'CSC 3115', title: 'Advanced Programming', studyYear: 3, semesterNumber: 1 },
      { code: 'CSC 3118', title: 'Computer Science Project I', studyYear: 3, semesterNumber: 1 },
      { code: 'CSC 3119', title: 'User Interface Design', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3110', title: 'Business Process Management', studyYear: 3, semesterNumber: 1, isElective: true },
      { code: 'CSC 3114', title: 'Cryptology and Coding Theory', studyYear: 3, semesterNumber: 1, isElective: true },
      { code: 'CSC 3117', title: 'Operations Research', studyYear: 3, semesterNumber: 1, isElective: true },
      { code: 'CSC 3121', title: 'Computer Graphics', studyYear: 3, semesterNumber: 1, isElective: true },
      { code: 'IST 3208', title: 'Modelling and Simulation', studyYear: 3, semesterNumber: 1, isElective: true },
      // Year 3 Semester II
      { code: 'CSC 3205', title: 'Compiler Design', studyYear: 3, semesterNumber: 2 },
      { code: 'CSC 3207', title: 'Computer Security', studyYear: 3, semesterNumber: 2 },
      { code: 'CSC 3211', title: 'Computer Science Project II', studyYear: 3, semesterNumber: 2 },
      { code: 'CSC 3217', title: 'Emerging Trends in Computer Science', studyYear: 3, semesterNumber: 2 },
      { code: 'BSSE 2206', title: 'Data Communications', studyYear: 3, semesterNumber: 2, isElective: true },
      { code: 'BSE 3202', title: 'Distributed Systems Development', studyYear: 3, semesterNumber: 2, isElective: true },
      { code: 'BSE 3205', title: 'Data Warehousing and Business Intelligence', studyYear: 3, semesterNumber: 2, isElective: true },
    ],
  },
  {
    code: 'BIST',
    name: 'Bachelor of Information Systems and Technology',
    school: 'SCIT',
    durationYears: 3,
    defaultStreams: DEFAULT_COCIS_STREAMS,
    planName: 'BIST Official Undergraduate Curriculum',
    curriculumStatus: 'VERIFIED_OFFICIAL',
    entries: [
      // Year 1 Semester I
      { code: 'IST 1101', title: 'Foundations of Information Systems and Technology', studyYear: 1, semesterNumber: 1 },
      { code: 'CSK 1101', title: 'Communication Skills', studyYear: 1, semesterNumber: 1 },
      { code: 'IST 1102', title: 'Emerging Trends in Information Systems and Technology', studyYear: 1, semesterNumber: 1 },
      { code: 'CSC 1107', title: 'Structured Programming', studyYear: 1, semesterNumber: 1 },
      { code: 'MTH 1110', title: 'Basic Mathematics', studyYear: 1, semesterNumber: 1 },
      // Year 1 Semester II
      { code: 'IST 1201', title: 'Applied Business Statistics', studyYear: 1, semesterNumber: 2 },
      { code: 'IST 1202', title: 'Introduction to Computer Networks', studyYear: 1, semesterNumber: 2 },
      { code: 'IST 1203', title: 'Data and Information Management I', studyYear: 1, semesterNumber: 2 },
      { code: 'IST 1204', title: 'Systems Analysis and Design', studyYear: 1, semesterNumber: 2 },
      { code: 'CSC 1214', title: 'Object Oriented Programming', studyYear: 1, semesterNumber: 2 },
      // Year 2 Semester I
      { code: 'IST 2101', title: 'Data and Information Management II', studyYear: 2, semesterNumber: 1 },
      { code: 'IST 2102', title: 'Web Systems and Technologies I', studyYear: 2, semesterNumber: 1 },
      { code: 'BAM 2102', title: 'Entrepreneurship Principles', studyYear: 2, semesterNumber: 1 },
      { code: 'IST 2103', title: 'Information Systems Security and Risk Management', studyYear: 2, semesterNumber: 1 },
      { code: 'IST 2104', title: 'Electronic Media Systems and Multimedia', studyYear: 2, semesterNumber: 1 },
      // Year 2 Semester II
      { code: 'IST 2201', title: 'System Administration', studyYear: 2, semesterNumber: 2 },
      { code: 'IST 2202', title: 'E-services', studyYear: 2, semesterNumber: 2 },
      { code: 'IST 2203', title: 'Research Methodology', studyYear: 2, semesterNumber: 2 },
      { code: 'IST 2204', title: 'IST Project Management', studyYear: 2, semesterNumber: 2 },
      { code: 'IST 2205', title: 'Web Systems and Technologies II', studyYear: 2, semesterNumber: 2 },
      // Year 3 Semester I (specialization tracks deduplicated across Security, Systems Dev, ISM)
      { code: 'IST 3101', title: 'Project I', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3102', title: 'Network Security', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3103', title: 'Enterprise Network Management', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3104', title: 'Intrusion Detection and Incident Management', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3105', title: 'Digital Forensics Investigation', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3106', title: 'Integrative Programming and Technologies', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3107', title: 'Intelligent Systems', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3108', title: 'Applications Development', studyYear: 3, semesterNumber: 1 },
      { code: 'CSC 3110', title: 'User Interface Design', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3109', title: 'Data Warehousing and Business Intelligence', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3110', title: 'Business Process Management', studyYear: 3, semesterNumber: 1 },
      { code: 'IST 3111', title: 'Information Systems Architecture', studyYear: 3, semesterNumber: 1 },
      // Year 3 Semester II (specialization tracks + electives deduplicated)
      { code: 'IST 3201', title: 'Project II', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 3202', title: 'Ethical Hacking', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 3203', title: 'IT Law and Ethics', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 3206', title: 'System Integration and Deployment', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 3207', title: 'Information Systems Strategy, Management and Acquisition', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 3204', title: 'Information Systems Audit', studyYear: 3, semesterNumber: 2, isElective: true },
      { code: 'IST 3205', title: 'Software Systems Testing', studyYear: 3, semesterNumber: 2, isElective: true },
      { code: 'IST 3208', title: 'Modelling and Simulation', studyYear: 3, semesterNumber: 2, isElective: true },
    ],
  },
  {
    code: 'BSSE',
    name: 'Bachelor of Science in Software Engineering',
    school: 'SCIT',
    durationYears: 4,
    defaultStreams: DEFAULT_COCIS_STREAMS,
    planName: 'BSSE Official Undergraduate Curriculum',
    curriculumStatus: 'VERIFIED_OFFICIAL',
    entries: [
      // Year 1 Semester I
      { code: 'BSE 1106', title: 'Problem Solving and Programming Concepts', studyYear: 1, semesterNumber: 1 },
      { code: 'CSK 1101', title: 'Communication Skills', studyYear: 1, semesterNumber: 1 },
      { code: 'BSE 1107', title: 'Mathematics for Software Engineers', studyYear: 1, semesterNumber: 1 },
      { code: 'BSE 1108', title: 'Technical Analysis and Design', studyYear: 1, semesterNumber: 1 },
      { code: 'IST 1101', title: 'Foundations of Information Systems and Technology', studyYear: 1, semesterNumber: 1 },
      // Year 1 Semester II
      { code: 'BSE 1206', title: 'Software Development Principles', studyYear: 1, semesterNumber: 2 },
      { code: 'MTH 2203', title: 'Numerical Analysis I', studyYear: 1, semesterNumber: 2 },
      { code: 'BSE 1209', title: 'Object Oriented Programming I', studyYear: 1, semesterNumber: 2 },
      { code: 'IST 1203', title: 'Data and Information Management I', studyYear: 1, semesterNumber: 2 },
      { code: 'BSE 1208', title: 'Introduction to Web Development', studyYear: 1, semesterNumber: 2 },
      // Year 2 Semester I
      { code: 'CSC 2114', title: 'Artificial Intelligence', studyYear: 2, semesterNumber: 1 },
      { code: 'CSC 2100', title: 'Data Structures and Algorithms', studyYear: 2, semesterNumber: 1 },
      { code: 'BSE 2106', title: 'Computer Networks', studyYear: 2, semesterNumber: 1 },
      { code: 'BSE 2105', title: 'Formal Methods', studyYear: 2, semesterNumber: 1 },
      { code: 'BSE 2107', title: 'Object Oriented Programming II', studyYear: 2, semesterNumber: 1 },
      // Year 2 Semester II
      { code: 'CSC 2200', title: 'Operating Systems', studyYear: 2, semesterNumber: 2 },
      { code: 'BSE 2206', title: 'Data Communication', studyYear: 2, semesterNumber: 2 },
      { code: 'BSE 2207', title: 'Emerging Web Development Technologies', studyYear: 2, semesterNumber: 2 },
      { code: 'BSE 2208', title: 'Requirements Engineering', studyYear: 2, semesterNumber: 2 },
      { code: 'BSE 2209', title: 'Mobile Programming Project', studyYear: 2, semesterNumber: 2 },
      // Year 3 Semester I
      { code: 'BSE 3114', title: 'Internet of Things: Technologies & Protocols', studyYear: 3, semesterNumber: 1 },
      { code: 'BSE 3113', title: 'Embedded Systems I', studyYear: 3, semesterNumber: 1 },
      { code: 'BSE 3104', title: 'Software Metrics', studyYear: 3, semesterNumber: 1 },
      { code: 'CSC 3119', title: 'User Interface Design', studyYear: 3, semesterNumber: 1 },
      { code: 'BSE 3106', title: 'Mobile Networks and Computing', studyYear: 3, semesterNumber: 1, isElective: true },
      { code: 'BSE 3105', title: 'Software Evolution', studyYear: 3, semesterNumber: 1, isElective: true },
      // Year 3 Semester II
      { code: 'BSE 3210', title: 'Software Architecture and Patterns', studyYear: 3, semesterNumber: 2 },
      { code: 'BSE 3211', title: 'Software Testing and Verification', studyYear: 3, semesterNumber: 2 },
      { code: 'IST 2203', title: 'Research Methodology', studyYear: 3, semesterNumber: 2 },
      { code: 'CSC 2206', title: 'Machine Learning', studyYear: 3, semesterNumber: 2 },
      { code: 'BSE 3214', title: 'Cloud Computing and Big Data', studyYear: 3, semesterNumber: 2, isElective: true },
      { code: 'BSE 3213', title: 'Embedded Systems II', studyYear: 3, semesterNumber: 2, isElective: true },
      // Year 4 Semester I
      { code: 'BSE 4100', title: 'Software Engineering Project I', studyYear: 4, semesterNumber: 1 },
      { code: 'BSE 4106', title: 'ICT Innovation and Entrepreneurship', studyYear: 4, semesterNumber: 1 },
      { code: 'BSE 4104', title: 'Emerging Trends in Software Engineering', studyYear: 4, semesterNumber: 1 },
      { code: 'BSE 4105', title: 'Software Integration and Deployment', studyYear: 4, semesterNumber: 1 },
      // Year 4 Semester II
      { code: 'BSE 4200', title: 'Software Engineering Project II', studyYear: 4, semesterNumber: 2 },
      { code: 'BSE 4202', title: 'Software Security', studyYear: 4, semesterNumber: 2 },
      { code: 'BSE 4203', title: 'Software Engineering Standards & Ethics', studyYear: 4, semesterNumber: 2 },
      { code: 'BSE 4205', title: 'Software Quality Management', studyYear: 4, semesterNumber: 2 },
    ],
  },
  {
    code: 'BLIS',
    name: 'Bachelor of Library and Information Science',
    school: 'EASLIS',
    durationYears: 3,
    defaultStreams: DEFAULT_COCIS_STREAMS,
    planName: 'BLIS Undergraduate Curriculum (Pending Official Units)',
    curriculumStatus: 'PENDING_OFFICIAL_UNITS',
    pendingReason:
      'The official CoCIS portal currently displays "details coming soon.." for BLIS without publishing the course unit breakdown. Cohorts are provisioned so EASLIS administrators or representatives can add verified MUELE/department course units.',
    entries: [],
  },
  {
    code: 'BRAM',
    name: 'Bachelor of Records and Archives Management',
    school: 'EASLIS',
    durationYears: 3,
    defaultStreams: DEFAULT_COCIS_STREAMS,
    planName: 'BRAM Undergraduate Curriculum (Pending Official Units)',
    curriculumStatus: 'PENDING_OFFICIAL_UNITS',
    pendingReason:
      'The official CoCIS portal currently displays "details coming soon.." for BRAM without publishing the course unit breakdown. Cohorts are provisioned so EASLIS administrators or representatives can add verified MUELE/department course units.',
    entries: [],
  },
];

export function collectUniqueCocisCourseUnits(): Array<{ code: string; title: string }> {
  const byCode = new Map<string, string>();
  for (const program of MAK_COCIS_PROGRAMS) {
    for (const entry of program.entries) {
      if (!byCode.has(entry.code)) {
        byCode.set(entry.code, entry.title);
      }
    }
  }
  return Array.from(byCode.entries())
    .map(([code, title]) => ({ code, title }))
    .sort((a, b) => a.code.localeCompare(b.code));
}

export function buildCocisActiveCohorts(academicStartYear = MAK_2026_2027_CALENDAR.startYear): CocisActiveCohortRecord[] {
  const cohorts: CocisActiveCohortRecord[] = [];
  for (const program of MAK_COCIS_PROGRAMS) {
    for (let studyYear = 1; studyYear <= program.durationYears; studyYear++) {
      const intakeYear = academicStartYear - (studyYear - 1);
      for (const stream of program.defaultStreams) {
        cohorts.push({
          programCode: program.code,
          intakeYear,
          stream,
          studyYear,
          durationYears: program.durationYears,
          cohortName: formatCohortName(program.code, intakeYear, stream),
          classCohortName: formatClassCohortName(program.code, studyYear, intakeYear, stream),
          curriculumStatus: program.curriculumStatus,
        });
      }
    }
  }
  return cohorts;
}

export function collectSemester2OfferingSpecs(academicStartYear = MAK_2026_2027_CALENDAR.startYear) {
  const cohorts = buildCocisActiveCohorts(academicStartYear);
  const specs: Array<{
    programCode: CocisProgramDefinition['code'];
    classCohortName: string;
    intakeYear: number;
    stream: string;
    studyYear: number;
    unitCode: string;
    unitTitle: string;
  }> = [];

  for (const cohort of cohorts) {
    const program = MAK_COCIS_PROGRAMS.find((item) => item.code === cohort.programCode);
    if (!program) continue;
    const sem2Units = program.entries.filter(
      (entry) => entry.studyYear === cohort.studyYear && entry.semesterNumber === 2,
    );
    for (const entry of sem2Units) {
      specs.push({
        programCode: program.code,
        classCohortName: cohort.classCohortName,
        intakeYear: cohort.intakeYear,
        stream: cohort.stream,
        studyYear: cohort.studyYear,
        unitCode: entry.code,
        unitTitle: entry.title,
      });
    }
  }

  return specs;
}

export function summarizeCocisCatalog() {
  const units = collectUniqueCocisCourseUnits();
  const cohorts = buildCocisActiveCohorts();
  const semester2Offerings = collectSemester2OfferingSpecs();
  const pendingPrograms = MAK_COCIS_PROGRAMS.filter(
    (program) => program.curriculumStatus === 'PENDING_OFFICIAL_UNITS',
  ).map((program) => ({
    code: program.code,
    name: program.name,
    school: program.school,
    reason: program.pendingReason ?? '',
  }));

  return {
    sourceUrl: MAK_COCIS_SOURCE_URL,
    verifiedDate: MAK_COCIS_VERIFIED_DATE,
    programCount: MAK_COCIS_PROGRAMS.length,
    unitCount: units.length,
    cohortCount: cohorts.length,
    semester2OfferingCount: semester2Offerings.length,
    pendingPrograms,
  };
}
