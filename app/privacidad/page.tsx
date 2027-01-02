export default function PoliticaPrivacidad() {
  return (
    <main
      style={{
        maxWidth: "850px",
        margin: "0 auto",
        padding: "40px 20px",
        fontFamily: "Arial, sans-serif",
        lineHeight: 1.6,
      }}
    >
      <h1>Política de Privacidad – Alerta OTAM</h1>

      <p>Última actualización: 1 de enero de 2027</p>

      <p>
        Alerta OTAM es una aplicación de alertas ciudadanas cuyo objetivo es
        facilitar el reporte y la visualización de situaciones de interés para
        la comunidad.
      </p>

      <h2>Información que puede utilizar la aplicación</h2>

      <p>
        Para brindar sus funciones, Alerta OTAM puede solicitar o procesar
        información como ubicación geográfica, descripción de reportes,
        fotografías, videos, audios e información técnica necesaria para el
        funcionamiento de las notificaciones.
      </p>

      <h2>Ubicación</h2>

      <p>
        La ubicación puede utilizarse para situar reportes en el mapa y para
        determinar qué alertas son relevantes para usuarios que se encuentran
        cerca de una situación reportada.
      </p>

      <h2>Fotografías, videos y audios</h2>

      <p>
        El usuario puede adjuntar voluntariamente fotografías, videos o audios
        a un reporte (la fotografía es obligatoria en reportes de mascotas). Estos archivos se utilizan para complementar la
        información comunicada mediante la aplicación.
      </p>

      <h2>Reportes de mascotas</h2>
      <p>
        Para reportar una mascota perdida o encontrada se requiere una foto,
        una descripción y un teléfono de contacto. El número se guarda por separado
        y se muestra únicamente al personal autorizado del Centro de Monitoreo,
        para facilitar el contacto relacionado con el reporte. No se publica en el
        mapa comunitario ni se envía al servicio de comparación inteligente.
        Cuando el servicio está disponible, las fotos y descripciones pueden
        procesarse mediante OpenAI para sugerir coincidencias entre mascotas.
        Las sugerencias requieren revisión humana. Evitá incluir personas,
        números de contacto u otros datos personales en las fotos y descripciones.
      </p>

      <h2>Buscados</h2>
      <p>El Centro puede publicar una copia revisada de la fotografía y una descripción pública de una mascota o un bien perdido o robado, previa verificación y autorización del responsable. Los avisos se muestran a usuarios cercanos durante su vigencia. Los datos de contacto y los aportes ciudadanos se reservan al personal autorizado. No publiques imágenes de personas ni datos privados. El centro puede retirar los avisos.</p>
      <h2>Notificaciones</h2>

      <p>
        Alerta OTAM puede utilizar notificaciones para informar sobre
        situaciones relevantes, alertas cercanas y otros avisos relacionados
        con las funciones de la aplicación.
      </p>

      <h2>Uso de la información</h2>

      <p>
        La información recibida se utiliza para proporcionar y mejorar las
        funciones de Alerta OTAM, organizar reportes, mostrar información
        relevante en el mapa y generar avisos relacionados con situaciones
        reportadas.
      </p>

      <h2>Identificador anónimo de instalación</h2>

      <p>
        La aplicación genera un identificador aleatorio en el dispositivo para
        calcular instalaciones y actividad general. Este identificador no
        contiene nombre, documento, teléfono ni correo electrónico. Si se
        reinstala la aplicación o se borran sus datos, puede generarse uno nuevo.
        Para prevenir abusos, el servidor emplea un identificador derivado y
        una cookie firmada de seguridad, registra cantidades de reportes por
        día y mes, y aplica límites de frecuencia. En versiones anteriores sin
        identificador también puede utilizarse una clave derivada de la dirección
        de red. Los contadores de cupo vencen a los 62 días y se depuran en las
        tareas periódicas del sistema. Las urgencias fuera del cupo se reservan
        para revisión del centro y no generan avisos automáticos.
      </p>

      <h2>Cuenta ciudadana verificada</h2>
      <p>Al habilitarse el registro, la persona puede verificar su correo mediante un código enviado por Supabase Auth y el proveedor de correo configurado. El correo, el estado de la cuenta y los identificadores de sesión se reservan a los sistemas autorizados; el correo no se publica ni se muestra a otros vecinos. Los reportes y aportes nuevos realizados con la cuenta se vinculan a ella para consultar su historial, aplicar límites y prevenir abusos. El administrador nacional puede revisar y suspender cuentas; las sesiones de una cuenta suspendida se invalidan. Los reportes anteriores sin titular verificado conservan únicamente su historial local de estado.</p>
      <h2>Centro de Monitoreo y organismos de respuesta</h2>

      <p>
        La descripción, ubicación exacta y archivos adjuntos no se muestran en
        el mapa comunitario. Pueden ser consultados por operadores autorizados
        del Centro de Monitoreo y por personal operativo habilitado, únicamente
        dentro de la jurisdicción y el tipo de emergencia que le corresponda.
      </p>

      <h2>Análisis automatizado</h2>

      <p>
        Algunos reportes pueden ser clasificados y resumidos mediante sistemas
        automatizados para ayudar a ordenar prioridades o detectar posibles
        coincidencias. El resultado es una asistencia para el operador y no una
        decisión policial, médica ni administrativa automática.
      </p>

      <h2>Servicios de terceros</h2>

      <p>
        La aplicación puede utilizar servicios tecnológicos de terceros
        necesarios para su funcionamiento, alojamiento, mapas, base de datos,
        análisis y envío de notificaciones, entre ellos Vercel, Supabase,
        OpenStreetMap, servicios geográficos oficiales, Firebase y OpenAI.
      </p>

      <h2>Conservación y solicitudes</h2>

      <p>
        Los reportes y registros operativos se conservan durante el tiempo
        necesario para la atención, seguimiento, seguridad y auditoría del
        servicio. Una persona puede solicitar información, corrección o
        eliminación de datos propios utilizando los canales oficiales del
        proyecto. La solicitud podrá requerir datos que permitan identificar el
        reporte sin revelar información de terceros.
      </p>

      <h2>Seguridad</h2>

      <p>
        Se aplican medidas razonables destinadas a proteger la información
        utilizada por la aplicación. Sin embargo, ningún sistema conectado a
        Internet puede garantizar seguridad absoluta.
      </p>

      <h2>Emergencias</h2>

      <p>
        Alerta OTAM no reemplaza al 911, Policía, Bomberos, servicios
        médicos de emergencia ni a ningún organismo oficial. Ante una
        emergencia o peligro inmediato, deben utilizarse los servicios
        oficiales correspondientes.
      </p>

      <h2>Privacidad de terceros</h2>

      <p>
        Los usuarios deben evitar compartir información personal innecesaria
        de otras personas y no deben exponerse a situaciones de riesgo para
        obtener fotografías, videos o audios.
      </p>

      <h2>Cambios en esta política</h2>

      <p>
        Esta Política de Privacidad podrá actualizarse cuando se incorporen
        nuevas funciones o cambie la forma en que opera la aplicación.
      </p>

      <h2>Contacto</h2>

      <p>
        Para consultas relacionadas con privacidad o con Alerta OTAM,
        puede utilizar los medios de contacto oficiales publicados por el
        proyecto.
      </p>

      <p>
        <strong>Alerta OTAM</strong>
        <br />
        Argentina
      </p>
    </main>
  );
}
