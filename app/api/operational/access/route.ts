import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  codesMatch,
  operationalConfigHasAccess,
  createOperationalToken,
  hashOperationalToken,
  operationalAudit,
  operationalCode,
  operationalCookieOptions,
  OPERATIONAL_COOKIE,
  serviceTypeForOrganizationType,
} from "@/lib/operationalAccess";
import { centerLicenseInclude } from "@/lib/centerLicense";
import { consumeRateLimit } from "@/lib/rateLimit";

const MAX_ATTEMPTS = 5;

export async function POST(
  request: Request
) {
  if (
    !(await consumeRateLimit(
      request,
      "operational-access",
      MAX_ATTEMPTS,
      15 * 60
    ))
  ) {
    return NextResponse.json(
      {
        success: false,
        error:
          "Demasiados intentos. Esperá 15 minutos.",
      },
      {
        status: 429,
      }
    );
  }

  try {
    const body =
      await request
        .json()
        .catch(() => ({}));

    const code =
      String(
        body.code || ""
      ).replace(
        /\D/g,
        ""
      );

    const officerName =
      String(
        body.officerName || ""
      )
        .trim()
        .slice(0, 100);

    if (
      !/^\d{6}$/.test(
        code
      ) ||
      officerName.length < 3
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Ingresá un código válido y tu nombre.",
        },
        {
          status: 400,
        }
      );
    }

    const configs =
      await prisma.operationalCodeConfig.findMany({
        where: { organizationId: { not: null } },
        include: {
          ownerUser: {
            include: {
              zones: true, ...centerLicenseInclude,
            },
          },
          organization: {
            include: {
              zones: true,
              network: true,
            },
          },
        },
      });

    const matches = configs
      .filter(config => operationalConfigHasAccess(config))
      .map(config => ({ config, current: operationalCode(config) }))
      .filter(({ current }) => codesMatch(current.code, code));

    if (
      matches.length !== 1
    ) {
      return NextResponse.json(
        {
          success: false,
          error:
            "Código incorrecto, vencido o no habilitado.",
        },
        {
          status: 401,
        }
      );
    }

    const { config, current } = matches[0];

    const organization = config.organization;
    const serviceType = serviceTypeForOrganizationType(organization?.type);
    if (!organization || !serviceType || !operationalConfigHasAccess(config)) {
      return NextResponse.json({ success: false, error: "Solicitá un código vigente de tu organismo." }, { status: 403 });
    }
    const agency = organization.name;

    if (current.expiresAt.getTime() <= Date.now()) {
      return NextResponse.json({ success: false, error: "El código acaba de vencer. Solicitá el actual." }, { status: 401 });
    }

    const token =
      createOperationalToken();

    const session =
      await prisma.operationalSession.create({
        data: {
          configId:
            config.id,
          tokenHash:
            hashOperationalToken(
              token
            ),
          officerName,
          agency,
          serviceType,
          revision:
            config.revision,
          expiresAt:
            current.expiresAt,
        },
      });

    await operationalAudit(
      config.id,
      officerName,
      "OPERATIONAL_ACCESS_GRANTED",
      {
        sessionId:
          session.id,
        details:
          config.organization
            ? `${config.organization.name} · ${config.organization.type} · ${serviceType}`
            : `${agency} · ${serviceType}`,
      }
    );

    const response =
      NextResponse.json({
        success: true,
        expiresAt:
          session.expiresAt,
        organization:
          config.organization
            ? {
                id:
                  config
                    .organization
                    .id,
                name:
                  config
                    .organization
                    .name,
                shortName:
                  config
                    .organization
                    .shortName,
                type:
                  config
                    .organization
                    .type,
                serviceType,
              }
            : null,
      });

    response.cookies.set(
      OPERATIONAL_COOKIE,
      token,
      {
        ...operationalCookieOptions,
        maxAge:
          Math.max(
            60,
            Math.floor(
              (session.expiresAt.getTime() -
                Date.now()) /
                1000
            )
          ),
      }
    );

    return response;
  } catch (error) {
    console.error(
      "Error habilitando acceso operativo:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          "No se pudo validar el acceso móvil operativo.",
      },
      {
        status: 500,
      }
    );
  }
}
