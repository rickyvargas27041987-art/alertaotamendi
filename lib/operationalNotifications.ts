import { prisma } from "@/lib/prisma";
import { sendWebPush } from "@/lib/webPush";
import { sendFcmNotification } from "@/lib/fcm";
import {
  configZones,
  type OperationalZone,
  type ServiceType,
} from "@/lib/operationalAccess";

type OperationalReport = {
  id: number;
  category: string;
  description: string;
  province: string | null;
  district: string | null;
  locality: string | null;
};

const SERVICE_ROUTING: Record<
  string,
  ServiceType[]
> = {
  "Delito / Robo": [
    "POLICE",
    "MUNICIPAL",
  ],
  "Persona sospechosa": [
    "POLICE",
    "MUNICIPAL",
  ],
  "Vehículo sospechoso": [
    "POLICE",
    "MUNICIPAL",
  ],

  Accidente: [
    "POLICE",
    "FIRE",
    "MEDICAL",
    "CIVIL_DEFENSE",
    "MUNICIPAL",
  ],

  Incendio: [
    "FIRE",
    "CIVIL_DEFENSE",
    "POLICE",
    "MUNICIPAL",
  ],

  "Defensa Civil": [
    "CIVIL_DEFENSE",
    "MUNICIPAL",
  ],

  Emergencia: [
    "POLICE",
    "FIRE",
    "MEDICAL",
    "CIVIL_DEFENSE",
    "MUNICIPAL",
  ],
};

function normalize(
  value: string | null
) {
  return (value ?? "")
    .trim()
    .toLocaleLowerCase(
      "es-AR"
    );
}

function zoneMatches(
  report: OperationalReport,
  zones: OperationalZone[]
) {
  return zones.some(
    (zone) =>
      normalize(
        zone.province
      ) ===
        normalize(
          report.province
        ) &&
      normalize(
        zone.district
      ) ===
        normalize(
          report.district
        ) &&
      (
        !zone.locality ||
        normalize(
          zone.locality
        ) ===
          normalize(
            report.locality
          )
      )
  );
}

function displayCategory(
  category: string
) {
  return category ===
    "Delito / Robo"
    ? "Hurto / Robo / Disturbio"
    : category;
}

function operationalTitle(
  report: OperationalReport,
  preventive: boolean
) {
  if (preventive) {
    return "⚠️ Alerta OTAM · Patrón preventivo";
  }

  return `🚨 Alerta OTAM · ${displayCategory(
    report.category
  )}`;
}

async function notifyServices(
  report: OperationalReport,
  services: ServiceType[],
  preventive = false
) {
  if (
    !services.length ||
    !report.province ||
    !report.district
  ) {
    return;
  }

  try {
    const subscriptions =
      await prisma.operationalPushSubscription.findMany({
        where: {
          enabled: true,
          session: {
            serviceType: {
              in: services,
            },
            revokedAt:
              null,
            expiresAt: {
              gt: new Date(),
            },
          },
        },

        include: {
          session: {
            include: {
              config: {
                include: {
                  ownerUser: {
                    include: {
                      zones: true,
                    },
                  },
                  organization: {
                    include: {
                      zones: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

    const recipients =
      subscriptions.filter(
        (item) =>
          item.session
            .revision ===
            item.session
              .config
              .revision &&
          zoneMatches(
            report,
            configZones(
              item.session
                .config
            )
          )
      );

    const fcmDevices =
      await prisma.operationalFcmDevice.findMany({
        where: {
          enabled: true,
          session: {
            serviceType: {
              in: services,
            },
            revokedAt:
              null,
            expiresAt: {
              gt: new Date(),
            },
          },
        },

        include: {
          session: {
            include: {
              config: {
                include: {
                  ownerUser: {
                    include: {
                      zones: true,
                    },
                  },
                  organization: {
                    include: {
                      zones: true,
                    },
                  },
                },
              },
            },
          },
        },
      });

    const fcmRecipients =
      fcmDevices.filter(
        (item) =>
          item.session
            .revision ===
            item.session
              .config
              .revision &&
          zoneMatches(
            report,
            configZones(
              item.session
                .config
            )
          )
      );

    const area = [
      report.locality,
      report.district,
    ]
      .filter(Boolean)
      .join(" · ");

    const title =
      operationalTitle(
        report,
        preventive
      );

    const body =
      `${
        area ||
        "Jurisdicción asignada"
      }: ${report.description.slice(
        0,
        180
      )}`;

    await Promise.allSettled(
      recipients.map(
        async (item) => {
          const result =
            await sendWebPush(
              item,
              {
                title,
                body,
                url:
                  `/operativo?report=${report.id}`,
                tag:
                  `operational-report-${report.id}`,
                reportId:
                  report.id,
                priority:
                  "critical",
                channel:
                  "operational",
              }
            );

          if (
            !result.ok &&
            [404, 410].includes(
              result.status
            )
          ) {
            await prisma
              .operationalPushSubscription
              .update({
                where: {
                  id:
                    item.id,
                },
                data: {
                  enabled:
                    false,
                },
              });
          }
        }
      )
    );

    await Promise.allSettled(
      fcmRecipients.map(
        async (item) => {
          const result =
            await sendFcmNotification(
              item.token,
              {
                title,
                body,
                url:
                  `/operativo?report=${report.id}`,
                tag:
                  `operational-report-${report.id}`,
                reportId:
                  report.id,
                priority:
                  "critical",
                channel:
                  "operational",
                showWhenBackground:
                  true,
              }
            );

          if (
            result.invalidToken
          ) {
            await prisma
              .operationalFcmDevice
              .update({
                where: {
                  id:
                    item.id,
                },
                data: {
                  enabled:
                    false,
                },
              });
          }
        }
      )
    );
  } catch (error) {
    console.error(
      "No se pudieron enviar avisos al personal operativo:",
      error
    );
  }
}

export async function notifyOperationalResponders(
  report: OperationalReport
) {
  return notifyServices(
    report,
    SERVICE_ROUTING[
      report.category
    ] ?? []
  );
}

export async function notifyPreventivePolice(
  report: OperationalReport
) {
  return notifyServices(
    report,
    [
      "POLICE",
      "MUNICIPAL",
    ],
    true
  );
}
